import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import PostEditor from '../components/PostEditor';
import { EditorError, alignEditorAsset, buildEditorData, cancelEditorUpload, canRetryEditorUpload, editorAssetToken, editorBumpDisabled, editorLength, editorLinkTarget, styleEditorText, formatEditorText, importEditorText, initialEditorValues, loadEditorPage, parseEditorPage, previewEditor, publishEditor, removeEditorAsset, sanitizeEditorPreview, saveEditorDraft, uploadEditorFile, withoutEditorAsset, type EditorContext, type EditorUploadProgress, type EditorValues } from './editor';

// Synthetic forms and mocked requests exercise the published community.js contract.
// This suite never uploads, saves a draft, or publishes to the live forum.
const csrf = 'fixture-editor-csrf-token';
function fixture(options: { action?: string; extra?: string; bumpAllowed?: boolean; csrf?: string } = {}) {
  return `<meta name="csrf-token" content="${options.csrf ?? csrf}"><form data-editor data-v2-form method="post" action="/actions/community" data-text-file-limit="2" data-file-limit="8">
    <input type="hidden" name="action" value="${options.action || 'post'}"><input type="hidden" name="id" value="${options.action === 'edit_post' ? '42' : '0'}">
    <input type="hidden" name="_csrf" value="old-token"><input type="hidden" name="operation_id" value="original-operation"><input type="hidden" name="expected_version" value="version-19">
    <input type="hidden" name="draft_revision" value="7"><input type="hidden" name="img" value="0"><input type="hidden" name="future_nonce" value="a"><input type="hidden" name="future_nonce" value="b">
    <label for="title">标题</label><input id="title" name="title" required maxlength="100" value="我的帖子"><label for="summary">简介</label><textarea id="summary" name="summary" maxlength="300">摘要</textarea>
    <label for="section">分类</label><select id="section" name="server_section" required><option value="agent" selected>Agent</option><option value="models">本地模型</option><option value="staff" disabled>管理</option></select>
    <label for="tags">标签</label><select id="tags" name="server_tags[]" multiple><option selected value="a">A</option><option selected value="b">B</option><option value="c">C</option></select>
    <label>可见性<select name="visibility"><option value="public">公开</option><option value="author_only">仅作者</option><option value="level_3">Lv3</option></select></label>
    <label for="content">正文</label><textarea name="content" id="content" required>第一段</textarea><fieldset disabled><input name="disabled_secret" value="never-send"></fieldset>
    <div data-bump-box data-bump-server-allowed="${options.bumpAllowed === false ? '0' : '1'}" data-bump-server-msg="服务器暂不允许"><label><input data-bump-check type="checkbox" name="server_bump" value="yes" checked>重新顶帖</label></div>
    <select data-code-language><option value="">纯文本</option><option value="typescript">TypeScript</option></select>
    <input type="file" data-file-image><input type="file" data-file-txt><input type="file" data-file-zip>
    <div data-editor-assets><div data-asset-key="asset123" data-asset-kind="image"><img src="/image?id=asset123"><span>测试图片</span><label><input name="footer_images[]" type="checkbox" value="asset123" checked>附在帖末</label><button data-asset-insert type="button">插入</button><button data-asset-remove type="button">移除</button></div></div>
    ${options.extra || ''}<button type="submit" data-compose-submit>发布</button></form>`;
}
function editor(html = fixture()): EditorContext { return parseEditorPage(html, '/add'); }
function set(context: EditorContext, values: EditorValues, name: string, value: string | boolean | string[]) { const field = context.controls.find(control => control.name === name)!; values[field.key] = value; }
function response(payload: unknown, status = 200, contentType = 'application/json'): Response { return { ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': contentType }), text: async () => contentType === 'text/html' ? String(payload) : JSON.stringify(payload) } as Response; }
let root: Root | null = null, container: HTMLDivElement | null = null;
afterEach(async () => { if (root) await act(async () => root?.unmount()); root = null; container?.remove(); container = null; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('运行时编辑器上下文与表单', () => {
  it('识别匿名登录页，禁止将登录 HTML 当作发帖表单', () => {
    const page = parseEditorPage('<body data-page="login"><form action="/actions/login"></form></body>', '/add');
    expect(page.status).toBe('login_required'); expect(page.canPublish).toBe(false);
    expect(() => buildEditorData(page, {}, 'publish')).toThrow(EditorError);
  });
  it('保留实际分类、选项、全部隐藏版本及重复字段，不猜测板块字段名', () => {
    const context = editor(), values = initialEditorValues(context);
    expect(context.canPublish).toBe(true); expect(context.codeLanguages).toEqual([{ value: '', label: '纯文本' }, { value: 'typescript', label: 'TypeScript' }]);
    set(context, values, 'server_section', 'models'); set(context, values, 'server_tags[]', ['b', 'c']);
    expect(context.controls.find(control => control.name === 'server_section')?.options).toContainEqual({ value: 'models', label: '本地模型', disabled: false });
    const data = buildEditorData(context, values, 'publish');
    expect(data.get('server_section')).toBe('models'); expect(data.getAll('server_tags[]')).toEqual(['b', 'c']);
    expect(data.getAll('future_nonce')).toEqual(['a', 'b']); expect(data.get('operation_id')).toBe('original-operation'); expect(data.get('expected_version')).toBe('version-19');
    expect(data.get('_csrf')).toBe(csrf); expect(data.has('disabled_secret')).toBe(false); expect(data.getAll('footer_images[]')).toEqual(['asset123']);
    expect(context.controls.some(control => control.name === '_csrf')).toBe(false);
    set(context, values, 'server_section', 'staff'); expect(() => buildEditorData(context, values, 'publish')).toThrow('重新选择');
  });
  it('缺 CSRF、错误表单动作、未知控件时明确禁用', () => {
    expect(editor(fixture({ csrf: '' })).canPublish).toBe(false);
    expect(editor(fixture().replace('action="/actions/community"', 'action="https://other.test/post"')).status).toBe('unavailable');
    expect(editor(fixture({ extra: '<input name="unknown" type="password">' })).canPublish).toBe(false);
    expect(editor('<main>无表单</main>').status).toBe('unavailable');
  });
  it('编辑使用原 edit_post 与 id，保留版本，不开放新帖草稿', () => {
    const context = editor(fixture({ action: 'edit_post' })), data = buildEditorData(context, initialEditorValues(context), 'publish');
    expect(context.mode).toBe('edit_post'); expect(context.canDraft).toBe(false); expect(data.get('id')).toBe('42'); expect(data.get('action')).toBe('edit_post'); expect(data.get('expected_version')).toBe('version-19');
  });
  it('私密或服务器禁止时不能重新顶帖，公共可用状态不擅自覆盖', () => {
    const context = editor(), values = initialEditorValues(context); expect(buildEditorData(context, values, 'publish').get('server_bump')).toBe('yes');
    set(context, values, 'visibility', 'author_only'); expect(editorBumpDisabled(context, values)).toBe(true); expect(buildEditorData(context, values, 'publish').has('server_bump')).toBe(false);
    const unavailable = editor(fixture({ bumpAllowed: false })); expect(buildEditorData(unavailable, initialEditorValues(unavailable), 'publish').has('server_bump')).toBe(false);
  });
  it('检验正文 code points、必填项和真实必选 checkbox', () => {
    const context = editor(fixture({ extra: '<label><input type="checkbox" name="agreement" value="1" required>同意</label>' })), values = initialEditorValues(context);
    expect(() => buildEditorData(context, values, 'publish')).toThrow('请勾选'); set(context, values, 'agreement', true); set(context, values, 'content', '😀'.repeat(40000));
    expect(editorLength(String(buildEditorData(context, values, 'publish').get('content')))).toBe(40000); set(context, values, 'content', '😀'.repeat(40001)); expect(() => buildEditorData(context, values, 'preview')).toThrow('40000');
  });
  it('GET 采用同源代理且接受登录重定向后的 HTML', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response('<body data-page="login"></body>', 200, 'text/html')); vi.stubGlobal('fetch', fetchMock);
    const context = await loadEditorPage('/add?board=11'); expect(context.status).toBe('login_required'); expect(fetchMock.mock.calls[0][0]).toBe('/forum/add?board=11'); expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin');
  });
});

describe('真实动作确认与不明写入保护（仅 mock）', () => {
  it('调用服务器 preview 并清理 HTML，保留安全链接', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ html: '<p>服务端预览<script>alert(1)</script><img src="/image?id=1" onerror="alert(2)"><a href="javascript:alert(1)">坏链接</a><a href="/msg?id=9">好链接</a><button>旧脚本按钮</button></p>' })); vi.stubGlobal('fetch', fetchMock);
    const context = editor(), result = await previewEditor(context, initialEditorValues(context));
    expect(result).toContain('服务端预览'); expect(result).not.toMatch(/script|onerror|javascript:|<button/); expect(result).toContain('https://openorigin.link/msg?id=9');
    const request = fetchMock.mock.calls[0][1]; expect(request.body.get('action')).toBe('preview'); expect(request.headers['X-Requested-With']).toBe('XMLHttpRequest');
  });
  it('草稿成功才更新 revision，下一次发布携带新版本和原操作标识', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ revision: 8, message: '已保存' })).mockResolvedValueOnce(response({ location: '/msg?id=99', message: '发布成功' })); vi.stubGlobal('fetch', fetchMock);
    const context = editor(), values = initialEditorValues(context); expect(await saveEditorDraft(context, values)).toBe('已保存'); expect(await publishEditor(context, values)).toEqual({ location: '/msg?id=99', message: '发布成功' });
    expect(fetchMock.mock.calls[1][1].body.get('draft_revision')).toBe('8'); expect(fetchMock.mock.calls[1][1].body.get('operation_id')).toBe('original-operation');
  });
  it('HTTP 200 缺发布确认不能显示成功，阻止重复提交', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ message: 'maybe' })); vi.stubGlobal('fetch', fetchMock); const context = editor(), values = initialEditorValues(context);
    await expect(publishEditor(context, values)).rejects.toMatchObject({ code: 'uncertain', requiresReload: true }); await expect(publishEditor(context, values)).rejects.toMatchObject({ code: 'uncertain' }); expect(fetchMock).toHaveBeenCalledTimes(1); expect(values[context.bodyKey!]).toBe('第一段');
  });
  it('拒绝跨域返回地址，不把服务器 200 当作发布确认', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ location: 'https://other.test/msg?id=1' }))); const context = editor(); await expect(publishEditor(context, initialEditorValues(context))).rejects.toMatchObject({ code: 'uncertain' });
  });
  it('冲突锁写入并保留输入，429明确失败可稍后手动重试', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ error: '版本冲突' }, 409)); vi.stubGlobal('fetch', fetchMock); const context = editor(), values = initialEditorValues(context);
    await expect(saveEditorDraft(context, values)).rejects.toMatchObject({ code: 'conflict', requiresReload: true }); await expect(saveEditorDraft(context, values)).rejects.toMatchObject({ code: 'uncertain' }); expect(fetchMock).toHaveBeenCalledTimes(1);
    const fresh = editor(); fetchMock.mockResolvedValueOnce(response({ error: '稍后再试' }, 429)).mockResolvedValueOnce(response({ revision: 9 })); await expect(saveEditorDraft(fresh, initialEditorValues(fresh))).rejects.toThrow('稍后再试'); await expect(saveEditorDraft(fresh, initialEditorValues(fresh))).resolves.toContain('已保存');
  });
  it('串行化发布、草稿与附件写操作', async () => {
    let finish!: (value: Response) => void; const fetchMock = vi.fn().mockImplementation(() => new Promise<Response>(resolve => { finish = resolve; })); vi.stubGlobal('fetch', fetchMock);
    const context = editor(), values = initialEditorValues(context), pending = saveEditorDraft(context, values); await expect(publishEditor(context, values)).rejects.toMatchObject({ code: 'busy' }); finish(response({ revision: 8 })); await pending; expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('超时覆盖响应正文读取；预览可重试，写入锁重复提交', async () => {
    vi.useFakeTimers(); const stalled = { ...response({}), text: () => new Promise<string>(() => {}) }; const fetchMock = vi.fn().mockResolvedValue(stalled); vi.stubGlobal('fetch', fetchMock);
    const context = editor(), values = initialEditorValues(context); const previewResult = previewEditor(context, values).catch(error => error); await vi.advanceTimersByTimeAsync(8001); expect(await previewResult).toMatchObject({ code: 'network' });
    const writeResult = saveEditorDraft(context, values).catch(error => error); await vi.advanceTimersByTimeAsync(20001); expect(await writeResult).toMatchObject({ code: 'uncertain', requiresReload: true }); await expect(saveEditorDraft(context, values)).rejects.toMatchObject({ code: 'uncertain' }); expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('图片、文本附件与 Markdown', () => {
  it('上传使用实际上下文、随机操作号和真实确认后才加入附件', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ kind: 'image', key: 'newimage', group: 71, url: '/image?id=newimage' })); vi.stubGlobal('fetch', fetchMock); const context = editor(), values = initialEditorValues(context), file = new File(['image-bytes'], 'photo.png', { type: 'image/png' });
    const asset = await uploadEditorFile(context, values, file, 'image'); expect(asset.key).toBe('newimage'); expect(context.assets).toContain(asset); const data = fetchMock.mock.calls[0][1].body as FormData;
    expect(data.get('action')).toBe('editor_upload'); expect(data.get('_csrf')).toBe(csrf); expect(data.get('id')).toBe('0'); expect(data.get('file')).toBeInstanceOf(File); expect(data.get('upload_operation')).toMatch(/^[a-f0-9]{32}$/);
    values[asset.footerControl!] = true; const published = buildEditorData(context, values, 'publish'); expect(published.get('img')).toBe('71'); expect(published.getAll('footer_images[]')).toEqual(['asset123', 'newimage']);
  });
  it('上传未确认不能添加卡片，不兼容格式不发请求', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ message: 'missing key' })); vi.stubGlobal('fetch', fetchMock); const context = editor(), values = initialEditorValues(context);
    await expect(uploadEditorFile(context, values, new File(['bad'], 'photo.gif', { type: 'image/gif' }), 'image')).rejects.toMatchObject({ code: 'invalid' }); expect(fetchMock).not.toHaveBeenCalled();
    await expect(uploadEditorFile(context, values, new File(['img'], 'photo.png', { type: 'image/png' }), 'image')).rejects.toMatchObject({ code: 'uncertain' }); expect(context.assets).toHaveLength(1);
  });
  it('真实移除后清理正文 token 与 footer，图片对齐修改实际内容', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ message: '已移除' }))); const context = editor(), values = initialEditorValues(context), asset = context.assets[0];
    const token = editorAssetToken(asset); expect(token).toBe('![图片](oo-image:asset123){center}'); const aligned = alignEditorAsset('开始\n' + token + '\n结束', asset, 'right'); expect(aligned).toContain('{right}'); expect(withoutEditorAsset(aligned, asset)).not.toContain('oo-image:');
    await removeEditorAsset(context, values, asset); expect(context.assets).toHaveLength(0); const data = buildEditorData(context, values, 'publish'); expect(data.has('footer_images[]')).toBe(false); expect(data.get('img')).toBe('0');
  });
  it('现有发布附件仅按运行时原 checkbox 名标记删除，不误用草稿删除', async () => {
    const html = fixture().replace('<button data-asset-remove type="button">移除</button>', '<label><input type="checkbox" data-asset-remove-on-save name="actual_remove[]" value="asset123">发布时移除</label>'); const context = editor(html), values = initialEditorValues(context), asset = context.assets[0];
    expect(asset.canRemove).toBe(false); values[asset.removeControl!] = true; expect(buildEditorData(context, values, 'publish').get('actual_remove[]')).toBe('asset123'); await expect(removeEditorAsset(context, values, asset)).rejects.toThrow('发布时');
  });
  it('本地导入只接受 UTF-8 文本，不访问网络', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); const file = new File(['hello'], 'note.md'); Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('导入正文😀').buffer }); expect(await importEditorText(file)).toBe('导入正文😀');
    const invalid = new File(['bad'], 'note.txt'); Object.defineProperty(invalid, 'arrayBuffer', { value: async () => new Uint8Array([255, 255]).buffer }); await expect(importEditorText(invalid)).rejects.toThrow('UTF-8'); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('分段补齐现有空行而不删除选区，正文缩进不改变代码或列表', () => {
    expect(formatEditorText('上\n下', 1, 3, 'paragraph')).toEqual({ value: '上\n\n下', start: 3, end: 4 });
    expect(formatEditorText('上\n\n下', 1, 1, 'paragraph')).toEqual({ value: '上\n\n下', start: 3, end: 3 });
    const indented = formatEditorText('段落\n  正文', 6, 7, 'proseIndent');
    expect(indented).toEqual({ value: '段落\n\u3000\u3000正文', start: 6, end: 7 });
    expect(formatEditorText(indented.value, 6, 7, 'proseIndent')).toEqual(indented);
    for (const text of ['- 项目', '1. 有序项', '## 标题', '\x60\x60\x60ts\ncode']) {
      expect(() => formatEditorText(text, text.length, text.length, 'proseIndent')).toThrow('普通正文');
    }
    expect(() => formatEditorText('a'.repeat(40000), 0, 0, 'paragraph')).toThrow('40000');
  });

  it('编辑已有链接时保留句末标点，图片不是普通链接', () => {
    expect(editorLinkTarget('见 https://example.test/a(b))。', 8, 8)).toEqual({ start: 2, end: 27, label: '', url: 'https://example.test/a(b)' });
    expect(editorLinkTarget('![图](https://example.test/p.png)', 2, 2).url).toBe('');
    expect(editorLinkTarget('说明', 0, 2)).toEqual({ start: 0, end: 2, label: '说明', url: '' });
  });

  it('格式工具操作真实选区，代码 fence 足够长，链接转义括号', () => {
    const bold = formatEditorText('你好世界', 2, 4, 'bold'); expect(bold).toEqual({ value: '你好**世界**', start: 4, end: 6 });
    expect(formatEditorText('abc```xyz', 0, 9, 'code', { language: 'typescript' }).value).toBe('````typescript\nabc```xyz\n````');
    expect(formatEditorText('', 0, 0, 'link', { url: 'https://example.test/a(b)', label: '链接' }).value).toBe('[链接](https://example.test/a%28b%29)');
    expect(() => formatEditorText('', 0, 0, 'link', { url: 'javascript:alert(1)' })).toThrow('完整');
    expect(formatEditorText('一\n二', 0, 3, 'indent').value).toBe('  一\n  二'); expect(formatEditorText('  一\n  二', 0, 7, 'outdent').value).toBe('一\n二');
    expect(sanitizeEditorPreview('<img src="data:text/html,test"><iframe src="/login"></iframe>')).toBe('');
  });
});

async function mount(html: string) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); const fetchMock = vi.fn().mockResolvedValue(response(html, 200, 'text/html')); vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container); const onBack = vi.fn(), onLogin = vi.fn(), onNavigate = vi.fn();
  await act(async () => { root!.render(React.createElement(PostEditor, { path: '/add', user: { name: '测试成员', profileUrl: '/user?id=1' }, onBack, onLogin, onNavigate })); });
  return { fetchMock, onBack, onLogin, onNavigate };
}
describe('大附件分片协议（仅合成会话与 mock PUT）', () => {
  it('按服务器分片参数上传，签名PUT不带cookies或CSRF，合并确认后才到100%', async () => {
    const finished = { kind: 'zip', key: 'archive1', file_name: 'notes.zip', byte_size: 5 };
    const progress: EditorUploadProgress[] = [];
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ partSize: 3, totalParts: 2, uploadedParts: 0, urls: { '1': 'https://uploads.example.test/part1', '2': 'https://uploads.example.test/part2' } })).mockResolvedValueOnce(response({ etag: 'etag-1' })).mockResolvedValueOnce(response({ etag: 'etag-2' })).mockImplementationOnce(async () => { expect(progress.some(state => state.percent === 100)).toBe(false); return response(finished); });
    vi.stubGlobal('fetch', fetchMock); const context = editor(), file = new File(['12345'], 'notes.zip');
    const asset = await uploadEditorFile(context, initialEditorValues(context), file, 'zip', undefined, state => progress.push(state));
    expect(asset.kind).toBe('zip'); expect(asset.key).toBe('archive1'); expect(progress.at(-1)).toMatchObject({ phase: 'confirmed', percent: 100, loaded: 5 });
    const calls = fetchMock.mock.calls; expect(calls[0][0]).toBe('/forum/actions/zip-upload'); expect(calls[0][1].body.get('phase')).toBe('start'); expect(calls[0][1].body.get('action')).toBe('b2_upload'); expect(calls[0][1].body.get('size')).toBe('5'); expect(calls[0][1].body.get('_csrf')).toBe(csrf);
    expect(calls[1][1].method).toBe('PUT'); expect(calls[1][1].credentials).toBe('omit'); expect(calls[1][1].headers).toBeUndefined(); expect(calls[1][1].body.size).toBe(3); expect(calls[2][1].body.size).toBe(2);
    expect(calls[3][1].body.get('phase')).toBe('finish'); expect(JSON.parse(calls[3][1].body.get('etags'))).toEqual({ '1': 'etag-1', '2': 'etag-2' }); expect(calls[3][1].body.get('upload_operation')).toBe(calls[0][1].body.get('upload_operation'));
  });
  it('尊重已上传分片并按需申请签名，断点恢复不猜测历史ETag', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response({ partSize: 3, totalParts: 2, uploadedParts: 1 })).mockResolvedValueOnce(response({ urls: { '2': 'https://uploads.example.test/part2' } })).mockResolvedValueOnce(response({ etag: 'second' })).mockResolvedValueOnce(response({ kind: 'zip', key: 'resumed', file_name: 'notes.zip', byte_size: 5 }));
    vi.stubGlobal('fetch', fetchMock); const context = editor(); await uploadEditorFile(context, initialEditorValues(context), new File(['12345'], 'notes.zip'), 'zip');
    expect(fetchMock.mock.calls[1][1].body.get('phase')).toBe('sign_parts'); expect(fetchMock.mock.calls[1][1].body.get('from')).toBe('2'); expect(fetchMock.mock.calls[2][1].body.size).toBe(2); expect(fetchMock.mock.calls[3][1].body.has('etags')).toBe(false);
  });
  it('分片403重新获取签名后以同一分片重试', async () => {
    vi.useFakeTimers(); const fetchMock = vi.fn().mockResolvedValueOnce(response({ partSize: 3, totalParts: 1, urls: { '1': 'https://uploads.example.test/expired' } })).mockResolvedValueOnce(response({ error: 'expired' }, 403)).mockResolvedValueOnce(response({ urls: { '1': 'https://uploads.example.test/fresh' } })).mockResolvedValueOnce(response({ etag: 'ok' })).mockResolvedValueOnce(response({ kind: 'zip', key: 'newarchive', file_name: 'a.zip', byte_size: 3 }));
    vi.stubGlobal('fetch', fetchMock); const context = editor(), pending = uploadEditorFile(context, initialEditorValues(context), new File(['123'], 'a.zip'), 'zip');
    await vi.advanceTimersByTimeAsync(1001); expect((await pending).key).toBe('newarchive'); expect(fetchMock.mock.calls[2][1].body.get('phase')).toBe('sign_parts'); expect(fetchMock.mock.calls[3][0]).toBe('https://uploads.example.test/fresh');
  });
  it('start结果不明保留原操作号，手动同文件重试可取回已完成附件', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(response({ kind: 'zip', key: 'existingzip', file_name: 'a.zip', byte_size: 3 })); vi.stubGlobal('fetch', fetchMock);
    const context = editor(), values = initialEditorValues(context), file = new File(['123'], 'a.zip'); await expect(uploadEditorFile(context, values, file, 'zip')).rejects.toMatchObject({ code: 'uncertain' }); expect(canRetryEditorUpload(context, file)).toBe(true);
    await expect(publishEditor(context, values)).rejects.toMatchObject({ code: 'uncertain' }); expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await uploadEditorFile(context, values, file, 'zip')).key).toBe('existingzip'); expect(fetchMock.mock.calls[1][1].body.get('upload_operation')).toBe(fetchMock.mock.calls[0][1].body.get('upload_operation')); expect(canRetryEditorUpload(context, file)).toBe(false);
  });
  it('拒绝非法签名地址，不发PUT、不添加假附件', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ partSize: 3, totalParts: 1, urls: { '1': 'javascript:alert(1)' } })); vi.stubGlobal('fetch', fetchMock); const context = editor(), file = new File(['123'], 'a.zip');
    await expect(uploadEditorFile(context, initialEditorValues(context), file, 'zip')).rejects.toMatchObject({ code: 'uncertain' }); expect(fetchMock).toHaveBeenCalledTimes(1); expect(context.assets).toHaveLength(1); expect(canRetryEditorUpload(context, file)).toBe(true);
  });
  it('明确取消调用同一会话cancel，确认取消后不finish也不添加卡片', async () => {
    let putting!: () => void;
    const entered = new Promise<void>(resolve => { putting = resolve; });
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      if (init.method === 'PUT') { putting(); return await new Promise<Response>((_resolve, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }); }); }
      const phase = (init.body as FormData).get('phase');
      return phase === 'cancel' ? response({ cancelled: true }) : response({ partSize: 3, totalParts: 1, urls: { '1': 'https://uploads.example.test/part1' } });
    });
    vi.stubGlobal('fetch', fetchMock); const context = editor(), values = initialEditorValues(context), file = new File(['123'], 'a.zip');
    const pending = uploadEditorFile(context, values, file, 'zip').catch(error => error); await entered; await cancelEditorUpload(context); expect(await pending).toMatchObject({ code: 'cancelled' });
    expect(context.assets).toHaveLength(1); expect(fetchMock.mock.calls.filter(call => call[1].method !== 'PUT').map(call => (call[1].body as FormData).get('phase'))).toEqual(['start', 'cancel']); expect(canRetryEditorUpload(context, file)).toBe(false); expect(() => buildEditorData(context, values, 'publish')).not.toThrow();
  });
  it('取消与完成竞争时采用服务器已完成结果，不丢失已上传附件', async () => {
    let putting!: () => void; const entered = new Promise<void>(resolve => { putting = resolve; });
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      if (init.method === 'PUT') { putting(); return await new Promise<Response>((_resolve, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }); }); }
      return (init.body as FormData).get('phase') === 'cancel' ? response({ kind: 'zip', key: 'racewinner', file_name: 'a.zip', byte_size: 3 }) : response({ partSize: 3, totalParts: 1, urls: { '1': 'https://uploads.example.test/part1' } });
    });
    vi.stubGlobal('fetch', fetchMock); const context = editor(), pending = uploadEditorFile(context, initialEditorValues(context), new File(['123'], 'a.zip'), 'zip'); await entered; await cancelEditorUpload(context); expect((await pending).key).toBe('racewinner'); expect(context.assets.some(asset => asset.key === 'racewinner')).toBe(true);
  });
});
describe('应用内编辑器交互', () => {
  it('初始读取不写入、不自动保存，未开放的大附件明确禁用', async () => {
    const { fetchMock } = await mount(fixture().replace('data-file-zip', 'data-unavailable')); expect(fetchMock).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls[0][1].method).toBeUndefined();
    expect(container!.textContent).toContain('当前账号未开放大附件上传'); const button = Array.from(container!.querySelectorAll('button')).find(item => item.textContent === '大附件')!; expect(button.disabled).toBe(true); expect(container!.querySelector('textarea[name="content"]')).not.toBeNull();
  });
  it('插入代码仅更新正文，格式设置不能意外提交外层表单', async () => {
    const { fetchMock } = await mount(fixture());
    await act(async () => container!.querySelector<HTMLButtonElement>('button[aria-label="代码块"]')!.click());
    const insert = Array.from(container!.querySelectorAll('button')).find(button => button.textContent === '插入代码')!;
    expect(insert.type).toBe('button'); await act(async () => insert.click());
    expect(container!.querySelector<HTMLTextAreaElement>('textarea[name="content"]')!.value).toContain('```'); expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('匿名页给真实登录操作，无网页兜底按钮', async () => {
    const { onLogin } = await mount('<body data-page="login"><form action="/actions/login"></form></body>'); const button = Array.from(container!.querySelectorAll('button')).find(item => item.textContent?.includes('登录后继续'))!; await act(async () => button.click()); expect(onLogin).toHaveBeenCalledTimes(1); expect(container!.textContent).not.toContain('打开网页');
  });
  it('登录或外链面板覆盖时active=false不抢安卓返回', async () => {
    const callbacks = await mount(fixture());
    await act(async () => root!.render(React.createElement(PostEditor, { path: '/add', user: { name: '测试成员', profileUrl: '/user?id=1' }, active: false, onBack: callbacks.onBack, onLogin: callbacks.onLogin, onNavigate: callbacks.onNavigate })));
    const event = new Event('openorigin:back', { cancelable: true }); await act(async () => window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false); expect((event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen).not.toBe(true); expect(callbacks.onBack).not.toHaveBeenCalled();
  });
  it('登录后重读权限，同一账号临时掉线再登录保留未保存输入', async () => {
    const callbacks = await mount('<body data-page="login"></body>'); callbacks.fetchMock.mockResolvedValue(response(fixture(), 200, 'text/html'));
    await act(async () => root!.render(React.createElement(PostEditor, { path: '/add', user: { name: '新会话', profileUrl: '/user?id=2' }, onBack: callbacks.onBack, onLogin: callbacks.onLogin, onNavigate: callbacks.onNavigate })));
    expect(callbacks.fetchMock).toHaveBeenCalledTimes(2); expect(container!.querySelector('textarea[name="content"]')).not.toBeNull();
    await act(async () => container!.querySelector<HTMLButtonElement>('button[aria-label="加粗"]')!.click()); const before = container!.querySelector<HTMLTextAreaElement>('textarea[name="content"]')!.value;
    await act(async () => root!.render(React.createElement(PostEditor, { path: '/add', user: null, onBack: callbacks.onBack, onLogin: callbacks.onLogin, onNavigate: callbacks.onNavigate })));
    expect(container!.querySelector('textarea[name="content"]')).toBeNull();
    await act(async () => root!.render(React.createElement(PostEditor, { path: '/add', user: { name: '新会话', profileUrl: '/user?id=2' }, onBack: callbacks.onBack, onLogin: callbacks.onLogin, onNavigate: callbacks.onNavigate })));
    expect(callbacks.fetchMock).toHaveBeenCalledTimes(2); expect(container!.querySelector<HTMLTextAreaElement>('textarea[name="content"]')!.value).toBe(before);
  });
  it('格式按钮、撤销和安卓返回实际生效，未保存稿件需要确认', async () => {
    const { onBack } = await mount(fixture()); const area = container!.querySelector<HTMLTextAreaElement>('textarea[name="content"]')!; area.setSelectionRange(0, 3); await act(async () => area.dispatchEvent(new Event('select', { bubbles: true })));
    await act(async () => container!.querySelector<HTMLButtonElement>('button[aria-label="加粗"]')!.click()); expect(area.value).toBe('**第一段**');
    await act(async () => container!.querySelector<HTMLButtonElement>('button[aria-label="撤销"]')!.click()); expect(area.value).toBe('第一段');
    const event = new Event('openorigin:back', { cancelable: true }); await act(async () => window.dispatchEvent(event)); expect(event.defaultPrevented).toBe(true); expect(onBack).not.toHaveBeenCalled(); expect(container!.querySelector('[role="dialog"]')?.textContent).toContain('离开编辑器');
    const leave = Array.from(container!.querySelectorAll('button')).find(item => item.textContent?.includes('放弃未保存输入'))!; await act(async () => leave.click()); expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('板块标签与活动约束', () => {
  it('只对具有论坛标签校验标记的发帖页校验 1–5 个标签，保存草稿允许不选', () => {
    const ctx = editor(fixture({ extra: `<div data-compose-err-summary></div>
      <div data-tag-picker><input type="radio" name="tag_board" value="3" checked>
      ${Array.from({ length: 6 }, (_, i) => `<input type="checkbox" name="tags[]" data-tag-section="3" value="${i}">`).join('')}</div>` }));
    const values = initialEditorValues(ctx);
    expect(buildEditorData(ctx, values, 'draft').has('tags[]')).toBe(false);
    expect(() => buildEditorData(ctx, values, 'publish')).toThrow('1–5');
    const tags = ctx.controls.filter(control => control.tag);
    for (const tag of tags.slice(0, 5)) values[tag.key] = true;
    expect(buildEditorData(ctx, values, 'publish').getAll('tags[]')).toHaveLength(5);
    values[tags[5].key] = true;
    expect(() => buildEditorData(ctx, values, 'publish')).toThrow('1–5');
  });

  it('板块活动随板块切换，不提交无关标签、隐藏字段或服务端禁用选项', () => {
    const ctx = editor(fixture({ extra: `
      <input type="radio" name="tag_board" value="3" checked><input type="radio" name="tag_board" value="11">
      <div data-compose-event-sec="3"><input type="checkbox" name="ev" value="one" checked><input type="hidden" name="activity" value="e1"></div>
      <div data-compose-event-sec="11" hidden><input type="checkbox" name="ev" value="two" checked disabled></div>
      <div data-compose-event-sec="11"><input type="checkbox" name="ev" value="permanently-disabled" checked disabled></div>
      <input type="checkbox" name="tags[]" data-tag-section="3" value="abc" checked>
      <input type="checkbox" name="tags[]" data-tag-section="11" value="xyz" checked>` }));
    const values = initialEditorValues(ctx);
    expect(buildEditorData(ctx, values, 'publish').getAll('tags[]')).toEqual(['abc']);
    const [oldBoard, newBoard] = ctx.controls.filter(field => field.name === 'tag_board');
    values[oldBoard.key] = false; values[newBoard.key] = true;
    const draft = buildEditorData(ctx, values, 'draft');
    expect(draft.getAll('tags[]')).toEqual(['xyz']);
    expect(draft.getAll('ev')).toEqual(['two']);
    expect(draft.has('activity')).toBe(false);
  });
});

describe('字色和字号仅写入论坛支持的正文格式', () => {
  it('同一选区调整字号与字色，不反复嵌套；可部分解除和全部清除', () => {
    const red = styleEditorText('内容', 0, 2, { color: 'red' });
    const large = styleEditorText(red.value, red.start, red.end, { size: 'large' });
    expect(large.value).toBe('[size=large][color=red]内容[/color][/size]');
    expect(styleEditorText(large.value, large.start, large.end, { color: 'blue' }).value)
      .toBe('[size=large][color=blue]内容[/color][/size]');
    const caret = large.value.indexOf('容');
    expect(styleEditorText(large.value, caret, caret, { color: 'default' }).value).toBe('[size=large]内容[/size]');
    expect(styleEditorText(large.value, caret, caret, 'clear').value).toBe('内容');
    expect(styleEditorText(red.value, red.value.indexOf('容'), red.value.indexOf('容') + 1, 'clear').value)
      .toBe('[color=red]内[/color]容');
  });
  it('跨行保留行内和围栏代码，拒绝空选区、纯代码和超长输入', () => {
    const code = '\x60\x60\x60js\n[color=red]代码[/color]\n\x60\x60\x60';
    const source = '甲\x60a\x60乙\n' + code + '\n丙';
    expect(styleEditorText(source, 0, source.length, { size: 'small' }).value)
      .toBe('[size=small]甲[/size]\x60a\x60[size=small]乙[/size]\n' + code + '\n[size=small]丙[/size]');
    expect(() => styleEditorText(code, 0, code.length, { color: 'green' })).toThrow('选中');
    expect(() => styleEditorText('正文', 1, 1, 'clear')).toThrow('选中');
    expect(() => styleEditorText('a'.repeat(40000), 0, 1, { size: 'large' })).toThrow('40000');
  });
});
