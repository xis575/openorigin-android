import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostEditor, { type PostEditorProps } from './PostEditor';

// Real editor parsing and submission, with all HTTP confined to synthetic responses.
const editorHtml = `<meta name="csrf-token" content="fixture-editor-back-csrf">
  <form data-editor action="/actions/community" method="post">
    <input type="hidden" name="action" value="post"><input type="hidden" name="id" value="0">
    <input type="hidden" name="draft_revision" value="7"><input type="hidden" name="img" value="0">
    <label>标题<input name="title" value="测试帖子" required></label>
    <label>正文<textarea name="content" required>服务器草稿</textarea></label>
    <button type="submit">发布帖子</button>
  </form>`;
const html = () => new Response(editorHtml, { headers: { 'Content-Type': 'text/html' } });
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn<typeof fetch>();
let host: HTMLDivElement;
let root: Root;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => { throw new Error('Unexpected HTTP request in editor back test'); });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function mount(options: Partial<PostEditorProps> = {}) {
  const props: PostEditorProps = { path: '/add', user: { name: '测试账号', profileUrl: '/user?identity=fixture' }, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), ...options };
  await act(async () => root.render(createElement(PostEditor, props)));
  return props;
}

function button(label: string) {
  const element = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(item => item.getAttribute('aria-label') === label || item.textContent === label);
  expect(element, `Expected button ${label}`).toBeDefined();
  return element!;
}

async function click(label: string) { await act(async () => button(label).click()); }
async function back(method: 'toolbar' | 'android') {
  if (method === 'toolbar') { await click('返回'); return; }
  const event = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
  await act(async () => { window.dispatchEvent(event); });
  return event;
}

async function enterDraft(value: string) {
  const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!;
  expect(textarea).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('手机端格式工具', () => {
  it('按选区分段、缩进和撤销，不发送请求', async () => {
    fetchMock.mockResolvedValueOnce(html());
    await mount();
    const body = host.querySelector<HTMLTextAreaElement>('textarea[name=content]')!;
    body.setSelectionRange(3, 5);
    await click('分段');
    expect(body.value).toBe('服务器\n\n草稿');
    body.setSelectionRange(5, 7);
    await click('缩进两格');
    expect(body.value).toBe('服务器\n\n\u3000\u3000草稿');
    await click('撤销');
    expect(body.value).toBe('服务器\n\n草稿');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('在链接内打开工具，回填并替换整个链接；继续编辑正文后关闭旧面板', async () => {
    fetchMock.mockResolvedValueOnce(html());
    await mount();
    const body = host.querySelector<HTMLTextAreaElement>('textarea[name=content]')!;
    await enterDraft('参见[资料](https://example.test/a)。');
    body.setSelectionRange(4, 4);
    await click('链接');
    const input = host.querySelector<HTMLInputElement>('.oo-editor-format-options input[type=url]')!;
    expect(input.value).toBe('https://example.test/a');
    expect(host.querySelector<HTMLInputElement>('.oo-editor-format-options input:not([type])')!.value).toBe('资料');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'https://example.test/b');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('更新链接');
    expect(body.value).toBe('参见[资料](https://example.test/b)。');
    await click('链接');
    await enterDraft('正文已修改');
    expect(host.querySelector('.oo-editor-format-options')).toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('编辑器返回：读取可取消，提交和未保存输入仍受保护', () => {
  it.each(['toolbar', 'android'] as const)('%s：初次读取未完成时一次返回即可离开并取消请求，迟到响应不再更新页面', async method => {
    const pending = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    const props = await mount();
    const signal = fetchMock.mock.calls[0][1]!.signal!;
    expect(host.textContent).toContain('正在读取编辑权限');
    expect(signal.aborted).toBe(false);

    const event = await back(method);
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(signal.aborted).toBe(true);
    if (event) { expect(event.defaultPrevented).toBe(true); expect(event.ooHandledByScreen).toBe(true); }

    await act(async () => pending.resolve(html()));
    expect(host.querySelector('textarea[aria-label="正文"]')).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(props.onNavigate).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(['toolbar', 'android'] as const)('%s：带未保存文字重新读取时先确认，继续编辑保留文字，明确放弃才取消读取并返回', async method => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(html()).mockReturnValueOnce(pending.promise);
    const props = await mount();
    await enterDraft('不能丢失的未保存输入');
    await click('重新读取并核对服务器内容');
    const signal = fetchMock.mock.calls[1][1]!.signal!;
    expect(signal.aborted).toBe(false);

    await back(method);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('离开编辑器？');
    expect(props.onBack).not.toHaveBeenCalled();
    expect(signal.aborted).toBe(false);
    await click('继续编辑');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('不能丢失的未保存输入');

    await back(method);
    await click('放弃未保存输入并离开');
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(signal.aborted).toBe(true);
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('读取失败和提交冲突各只提供一次重读，核对后选用服务器内容才解除保护', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(html())
      .mockResolvedValueOnce(new Response('{"error":"版本冲突"}', { status: 409, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(html());
    const props = await mount();
    const reloads = () => Array.from(host.querySelectorAll('button')).filter(item => item.textContent?.startsWith('重新读取'));
    expect(reloads()).toHaveLength(1);
    await click('重新读取');
    await enterDraft('未发布文字');
    const scroll = host.querySelector<HTMLElement>('.oo-editor-scroll')!;
    scroll.scrollTop = 650;
    await click('发布帖子');
    expect(reloads()).toHaveLength(1);
    expect(scroll.scrollTop).toBe(0);
    await click('重新读取并核对');
    expect(reloads()).toHaveLength(0);
    expect(button('发布帖子').disabled).toBe(true);
    await click('使用服务器内容');
    expect(reloads()).toHaveLength(1);
    expect(button('发布帖子').disabled).toBe(false);
    await back('toolbar');
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });

  it.each(['toolbar', 'android'] as const)('%s：核对期间返回也需确认，继续编辑后可还原原稿', async method => {
    fetchMock.mockResolvedValueOnce(html()).mockResolvedValueOnce(html());
    const props = await mount();
    await enterDraft('本地文字');
    await click('重新读取');
    await back(method);
    expect(props.onBack).not.toHaveBeenCalled();
    await click('继续编辑');
    await click('恢复我的输入');
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('本地文字');
    expect(button('发布帖子').disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('重读遇到登录页与无表单时不提供无效恢复，原账号登录后重试仍能取回输入', async () => {
    const page = (source: string) => new Response(source, { headers: { 'Content-Type': 'text/html' } });
    fetchMock.mockResolvedValueOnce(html()).mockResolvedValueOnce(page('<body data-page="login"></body>'))
      .mockResolvedValueOnce(page('<main>暂时无法编辑</main>')).mockResolvedValueOnce(html());
    const props = await mount();
    await enterDraft('重登后保留');
    await click('重新读取');
    expect(host.textContent).not.toContain('恢复我的输入');
    await click('登录后继续');
    expect(props.onLogin).toHaveBeenCalledOnce();
    await mount({ user: null });
    await mount(props);
    expect(host.textContent).not.toContain('恢复我的输入');
    await click('重新读取');
    await click('恢复我的输入');
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('重登后保留');
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('发布请求进行中，系统返回不离开、不取消提交，待服务器确认后正常跳转', async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(html()).mockReturnValueOnce(pending.promise);
    const props = await mount();
    expect(button('发布帖子').disabled).toBe(false);
    expect(host.querySelector('form')!.checkValidity()).toBe(true);
    await click('发布帖子');
    expect(fetchMock.mock.calls[1][1]!.method).toBe('POST');
    const signal = fetchMock.mock.calls[1][1]!.signal!;
    expect(button('返回').disabled).toBe(true);
    expect(host.querySelector('.oo-editor-header [role=status]')?.textContent).toContain('正在发布');

    const event = await back('android');
    expect(event?.defaultPrevented).toBe(true);
    expect(props.onBack).not.toHaveBeenCalled();
    expect(signal.aborted).toBe(false);
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => pending.resolve(json({ location: '/msg?id=42', message: '已发布' })));
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=42');
    expect(props.onBack).not.toHaveBeenCalled();
  });

  it('离开时可只保存草稿，服务器确认前不能重复保存或返回，不发布', async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(html()).mockReturnValueOnce(pending.promise);
    const props = await mount();
    await enterDraft('待续的草稿');
    await back('android');
    const saveLeave = button('保存草稿并离开');
    await act(async () => { saveLeave.click(); saveLeave.click(); });
    await back('android');
    expect(props.onBack).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const data = fetchMock.mock.calls[1][1]!.body as FormData;
    expect(data.get('action')).toBe('draft');
    expect(data.get('content')).toBe('待续的草稿');
    expect(data.get('draft_revision')).toBe('7');
    await act(async () => pending.resolve(json({ revision: 8 })));
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(props.onNavigate).not.toHaveBeenCalled();
  });

  it('保存结果不明时留在编辑器，保留输入，核对前不再提供保存并离开', async () => {
    fetchMock.mockResolvedValueOnce(html()).mockResolvedValueOnce(json({}));
    const props = await mount();
    await enterDraft('不能丢失的文字');
    await back('toolbar');
    await click('保存草稿并离开');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('缺少完成确认');
    expect(host.querySelector<HTMLTextAreaElement>('.oo-editor-body')?.value).toBe('不能丢失的文字');
    await back('toolbar');
    expect(host.querySelector('[role="dialog"]')?.textContent).not.toContain('保存草稿并离开');
    expect(props.onBack).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('预览链接离开时保存草稿，正在保存时的其他链接不能改写原目标', async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(html()).mockResolvedValueOnce(json({
      html: '<a href="/msg?id=98">原目标</a><a href="/msg?id=99">新目标</a>',
    })).mockReturnValueOnce(pending.promise);
    const props = await mount();
    await enterDraft('保留原目标');
    await click('预览');
    const follow = async (index: number) => act(async () => host.querySelectorAll<HTMLAnchorElement>('.oo-editor-preview a')[index].click());
    await follow(0);
    await click('保存草稿并离开');
    await follow(1);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(props.onNavigate).not.toHaveBeenCalled();
    await act(async () => pending.resolve(json({ revision: 9 })));
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=98');
    expect(props.onBack).not.toHaveBeenCalled();
  });

  it('草稿保存时切换账号，迟到确认既不能离开也不能显示旧草稿', async () => {
    const pending = deferred<Response>();
    fetchMock.mockResolvedValueOnce(html()).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(html());
    const props = await mount();
    await enterDraft('旧账号内容');
    await back('toolbar');
    await click('保存草稿并离开');
    await mount({ ...props, user: { name: '新账号', profileUrl: '/user?identity=other' } });
    await act(async () => pending.resolve(json({ revision: 8 })));
    expect(props.onBack).not.toHaveBeenCalled();
    expect(props.onNavigate).not.toHaveBeenCalled();
    expect(host.querySelector<HTMLTextAreaElement>('.oo-editor-body')?.value).toBe('服务器草稿');
  });

  it('已修改草稿时第二次系统返回只关闭确认，文字仍保留且不提交', async () => {
    fetchMock.mockResolvedValueOnce(html());
    const props = await mount();
    await enterDraft('继续保留的正文');
    await back('android');
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    await back('android');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('继续保留的正文');
    expect(props.onBack).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('服务器明确提供的标题格式仍然校验，通过后真实点击发布才发送', async () => {
    fetchMock.mockResolvedValueOnce(new Response(editorHtml.replace('name="title"', 'name="title" pattern="[A-Z]+"'), { headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValueOnce(json({ location: '/msg?id=42', message: '已发布' }));
    const props = await mount();
    const title = host.querySelector<HTMLInputElement>('input[name="title"]')!;
    expect(title.pattern).toBe('[A-Z]+');
    expect(host.querySelector('form')!.checkValidity()).toBe(false);
    await click('发布帖子');
    expect(fetchMock).toHaveBeenCalledOnce();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'HELLO');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector('form')!.checkValidity()).toBe(true);
    await click('发布帖子');
    expect(fetchMock.mock.calls[1][1]!.method).toBe('POST');
    expect((fetchMock.mock.calls[1][1]!.body as FormData).get('title')).toBe('HELLO');
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=42');
  });

  it('编辑器被其他页面覆盖时不抢系统返回，也不取消后台读取', async () => {
    const pending = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    const props = await mount({ active: false });
    const signal = fetchMock.mock.calls[0][1]!.signal!;
    const event = await back('android');
    expect(event?.defaultPrevented).toBe(false);
    expect(event?.ooHandledByScreen).toBeUndefined();
    expect(props.onBack).not.toHaveBeenCalled();
    expect(signal.aborted).toBe(false);
  });
});

describe('移动发帖选项使用论坛原始控件', () => {
  const compose = (reorder = false) => {
    const boards = ['<input class="o-tag-board" type="radio" id="b3" name="tag_board" value="3" checked><label for="b3">开源作品<span>12</span></label>',
      '<label><input class="o-tag-board" type="radio" name="tag_board" value="11">模型 2<span>10</span></label>'];
    if (reorder) boards.reverse();
    const metadata = `<label>参与全站活动：第 01 期 · 学习征集 勾选后本帖自动参赛。<input type="checkbox" name="campaign" value="site"></label>
      <div hidden data-compose-event-sec="11"><label><input type="checkbox" name="campaign" value="model" disabled>参与「模型 2」板块活动：模型比赛 勾选后本帖自动参赛。</label></div>
      <label>简介 选填 · 最多 200 字。公开帖和等级帖的简介可被访客和搜索引擎看到。<textarea name="summary" maxlength="200"></textarea></label>
      <div data-tag-picker>${boards.join('')}
        <div class="o-tag-group" data-tag-section="3" data-board-name="开源作品"><label><input type="checkbox" name="tags[]" data-tag-section="3" value="a" checked>项目</label></div>
        <div class="o-tag-group" data-tag-section="11" data-board-name="模型 2"><label><input type="checkbox" name="tags[]" data-tag-section="11" value="b">权重</label></div>
      </div>
      <label>可见性<select name="visibility"><option value="public">公开</option><option value="author_only">仅作者</option><option value="staff" disabled>管理</option></select></label>`;
    return new Response(editorHtml.replace('<label>正文', metadata + '<label>正文'), { headers: { 'Content-Type': 'text/html' } });
  };
  async function choice(value: string) {
    const label = host.querySelector<HTMLInputElement>(`input[value="${value}"]`)?.closest('label');
    expect(label, value).toBeDefined();
    await act(async () => label!.click());
  }

  it('标题回车进入简介，输入法确认不劫持，均不自动提交', async () => {
    fetchMock.mockResolvedValueOnce(compose());
    await mount();
    const title = host.querySelector<HTMLInputElement>('input[name="title"]')!;
    title.focus();
    const key = (isComposing: boolean) => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing });
    const ime = key(true);
    await act(async () => { title.dispatchEvent(ime); });
    expect(ime.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(title);
    const enter = key(false);
    await act(async () => { title.dispatchEvent(enter); });
    expect(enter.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(host.querySelector('textarea[name="summary"]'));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('显示板块名称、活动状态和简介说明，切换后只提交当前可选字段', async () => {
    fetchMock.mockResolvedValueOnce(compose()).mockResolvedValueOnce(json({ location: '/msg?id=42' }));
    await mount();
    expect(host.textContent).not.toContain('开源作品12');
    expect(host.textContent).toContain('模型 2');
    expect(host.textContent).not.toContain('模型比赛');
    expect(host.textContent).not.toContain('权重');
    expect(host.querySelector('.oo-editor-summary-field')?.textContent).toContain('搜索引擎');
    expect(host.querySelector('.oo-editor-header')?.textContent).not.toContain('重新读取');
    await choice('11');
    expect(host.textContent).toContain('模型比赛');
    expect(host.querySelector('input[value="a"]')).toBeNull();
    await choice('model');
    expect(host.querySelector('input[value="model"]')?.closest('label')?.textContent).toContain('已选择');
    await choice('b');
    expect(button('管理').disabled).toBe(true);
    await click('仅作者');
    expect(button('仅作者').getAttribute('aria-pressed')).toBe('true');
    expect(fetchMock).toHaveBeenCalledOnce();
    await click('发布帖子');
    const data = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(data.get('tag_board')).toBe('11');
    expect(data.getAll('campaign')).toEqual(['model']);
    expect(data.getAll('tags[]')).toEqual(['b']);
    expect(data.get('visibility')).toBe('author_only');
  });

  it('长发布选项可直接跳到正文，不弹键盘、不改选项也不提交', async () => {
    fetchMock.mockResolvedValueOnce(compose());
    await mount();
    const anchor = host.querySelector<HTMLElement>('.oo-editor-body-bar')!;
    anchor.scrollIntoView = vi.fn();
    await click('跳至正文');
    expect(anchor.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    expect(document.activeElement).not.toBe(host.querySelector('.oo-editor-body'));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('重新读取后按选项真实值恢复，不能按新版列表位置选错板块', async () => {
    fetchMock.mockResolvedValueOnce(compose()).mockResolvedValueOnce(compose(true));
    await mount(); await choice('11'); await choice('b');
    await click('重新读取'); await click('恢复我的输入');
    expect(host.querySelector<HTMLInputElement>('input[value="11"]')?.checked).toBe(true);
    expect(host.querySelector<HTMLInputElement>('input[value="b"]')?.checked).toBe(true);
    await choice('3');
    expect(host.querySelector<HTMLInputElement>('input[value="a"]')?.checked).toBe(false);
    await back('android');
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });
});

describe('对照编辑与格式面板', () => {
  it.each(['toolbar', 'android'] as const)('%s 返回逐层关闭格式、对照与预览，不误退出或提交', async method => {
    fetchMock.mockResolvedValueOnce(html()).mockResolvedValueOnce(json({ html: '<p>预览</p>' }));
    const props = await mount();
    await enterDraft('尚未发表');
    await click('对照');
    await click('字色与字号');
    await back(method);
    expect(host.querySelector('.oo-style-panel')).toBeNull();
    expect(host.querySelector('.oo-editor-compare')).not.toBeNull();
    await back(method);
    expect(host.querySelector('.oo-editor-compare')).toBeNull();
    expect(host.querySelector('[role=dialog]')).toBeNull();
    await click('预览');
    await back(method);
    expect(host.querySelector<HTMLTextAreaElement>('.oo-editor-body')?.hidden).toBe(false);
    expect(host.querySelector<HTMLTextAreaElement>('.oo-editor-body')?.value).toBe('尚未发表');
    expect(host.querySelector('[role=dialog]')).toBeNull();
    await back(method);
    expect(host.querySelector('[role=dialog]')).not.toBeNull();
    expect(host.querySelector('.oo-editor-header')?.hasAttribute('inert')).toBe(true);
    expect(host.querySelector('.oo-editor-scroll')?.hasAttribute('inert')).toBe(true);
    expect(props.onBack).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls).toHaveLength(2);
  });

  it('调整字色可以撤销；对照、预览共用同一结果，编辑时不自动请求', async () => {
    fetchMock.mockResolvedValueOnce(html())
      .mockResolvedValueOnce(json({ html: '<span class="o-text-red">服务端红字</span>' }))
      .mockResolvedValueOnce(json({ html: '<p>第二次预览</p>' }));
    await mount();
    const body = host.querySelector<HTMLTextAreaElement>('.oo-editor-body')!;
    body.setSelectionRange(0, 3);
    await click('字色与字号');
    await click('字色：红色');
    expect(body.value).toBe('[color=red]服务器[/color]草稿');
    await click('撤销');
    expect(body.value).toBe('服务器草稿');
    await click('重做');
    expect(fetchMock).toHaveBeenCalledOnce();
    await click('对照');
    expect(host.querySelector('.oo-editor-compare .oo-editor-body')).toBe(body);
    expect(host.querySelector('.oo-editor-preview .o-text-red')?.textContent).toBe('服务端红字');
    await click('预览');
    expect(body.hidden).toBe(true);
    await click('对照');
    expect(body.hidden).toBe(false);
    await enterDraft('更新但不自动发送');
    expect(host.textContent).toContain('更新预览');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await click('对照');
    expect(host.querySelector('.oo-editor-preview')?.textContent).toBe('第二次预览');
    expect(body.value).toBe('更新但不自动发送');
    expect(fetchMock.mock.calls.slice(1).map(([, opts]) => (opts?.body as FormData).get('action'))).toEqual(['preview', 'preview']);
  });

  it('空选区和预览失败都不丢正文，系统返回优先关闭样式面板', async () => {
    fetchMock.mockResolvedValueOnce(html()).mockRejectedValueOnce(new Error('offline'));
    const props = await mount();
    await enterDraft('保留这段正文');
    const body = host.querySelector<HTMLTextAreaElement>('.oo-editor-body')!;
    body.setSelectionRange(0, 0);
    await click('字色与字号');
    await click('字号：大号');
    expect(host.querySelector('.oo-style-panel [role=alert]')?.textContent).toContain('选中');
    await back('android');
    expect(host.querySelector('.oo-style-panel')).toBeNull();
    expect(props.onBack).not.toHaveBeenCalled();
    await click('对照');
    expect(body.hidden).toBe(false);
    expect(body.value).toBe('保留这段正文');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('手机端编辑旧帖与附件', () => {
  function editPage() {
    const form = editorHtml.replace('value="post"', 'value="edit_post"').replace('name="id" value="0"', 'name="id" value="42"')
      .replace('服务器草稿', '首段\n![封面](oo-image:a01234bcdef5678901234543.jpg){right}\n结尾')
      .replace('</form>', `<div data-bump-box data-bump-server-allowed="1">
        <label><input type="checkbox" data-bump-check name="bump" value="yes">重新顶帖</label>
        <label><input type="checkbox" name="bump_notify_watchers" checked>通知关注者</label>
      </div>
      <div data-editor-assets><div data-asset-key="a01234bcdef5678901234543.jpg" data-asset-kind="image"><span>封面图</span>
        <label><input type="checkbox" name="footer_images[]" value="a01234bcdef5678901234543.jpg" checked>附在帖末</label>
        <button data-asset-insert type="button">插入</button>
        <label><input type="checkbox" data-asset-remove-on-save name="remove_images[]" value="a01234bcdef5678901234543.jpg">保存时移除</label>
      </div></div></form>`);
    return new Response(form, { headers: { 'Content-Type': 'text/html' } });
  }
  const check = async (name: string) => {
    const input = host.querySelector<HTMLInputElement>('input[name="' + name + '"]')!;
    await act(async () => input.click());
  };

  it('编辑已发布帖子时离开不能代替保存，继续编辑不影响已有附件', async () => {
    fetchMock.mockResolvedValueOnce(editPage());
    const props = await mount({ path: '/add?id=42' });
    await enterDraft('未发布的修改');
    await back('android');
    expect(host.querySelector('[role="dialog"]')?.textContent).not.toContain('保存草稿并离开');
    await click('继续编辑');
    expect(host.querySelector<HTMLTextAreaElement>('.oo-editor-body')?.value).toBe('未发布的修改');
    expect(host.textContent).toContain('封面图');
    expect(props.onBack).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('旧帖不展示新帖草稿，重新插入使用原对齐，顶帖保存后不会二次提交', async () => {
    fetchMock.mockResolvedValueOnce(editPage()).mockResolvedValueOnce(json({ location: '/msg?id=42' }));
    const props = await mount({ path: '/add?id=42' });
    const body = host.querySelector<HTMLTextAreaElement>('textarea[name=content]')!;
    expect(host.textContent).not.toContain('保存草稿');
    expect(host.querySelector<HTMLSelectElement>('.oo-editor-asset select')?.value).toBe('right');
    body.setSelectionRange(body.value.length, body.value.length);
    await click('插入正文');
    expect(body.value.match(/oo-image:a01234bcdef5678901234543.jpg\)\{right\}/g)).toHaveLength(2);
    expect(host.textContent).not.toContain('通知关注者');
    await check('bump');
    expect(host.textContent).toContain('通知关注者');
    await click('保存并重新顶帖');
    const data = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(data.get('action')).toBe('edit_post');
    expect(data.get('id')).toBe('42');
    expect(data.get('bump')).toBe('yes');
    expect(data.get('bump_notify_watchers')).toBe('on');
    expect(data.get('content')).toEqual(body.value);
    expect(data.getAll('footer_images[]')).toEqual(['a01234bcdef5678901234543.jpg']);
    expect(data.has('remove_images[]')).toBe(false);
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=42');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('已发布附件移除可撤回，系统返回不提交；确认后只发送移除而非同时附在帖末', async () => {
    fetchMock.mockResolvedValueOnce(editPage()).mockResolvedValueOnce(json({ location: '/msg?id=42' }));
    const props = await mount({ path: '/add?id=42' });
    const footer = host.querySelector<HTMLInputElement>('input[name="footer_images[]"]')!;
    await check('remove_images[]');
    expect(footer.disabled).toBe(true);
    expect(footer.checked).toBe(false);
    expect(button('插入正文').disabled).toBe(true);
    expect(host.querySelector('.oo-editor-media summary')?.textContent).toContain('待移除 1');
    await click('保存修改');
    expect(host.querySelector('[role=dialog]')?.textContent).toContain('封面图');
    await back('android');
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(props.onBack).not.toHaveBeenCalled();
    await check('remove_images[]');
    expect(footer.checked).toBe(true);
    expect(footer.disabled).toBe(false);
    await check('remove_images[]');
    await click('保存修改');
    expect(fetchMock).toHaveBeenCalledOnce();
    await click('确认移除并保存');
    const data = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(data.getAll('remove_images[]')).toEqual(['a01234bcdef5678901234543.jpg']);
    expect(data.has('footer_images[]')).toBe(false);
    expect(data.get('content')).not.toContain('oo-image:');
    expect(data.get('action')).toBe('edit_post');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('修改说明可见且核对后不丢失，保留旧附件，不自动顶帖或通知', async () => {
    const source = (await editPage().text()).replace('data-bump-check', 'checked data-bump-check')
      .replace('</form>', `<label>修改说明<input name="reason" required maxlength="160"></label>
        <div data-editor-assets><div data-asset-kind="legacy" data-asset-key="old">
          <label><input type="checkbox" name="footer_files[]" value="old" checked>附在帖末</label>
          <label><input type="checkbox" data-asset-remove-on-save name="remove_files[]" value="old" checked>保存时移除</label>
        </div></div></form>`);
    const response = () => new Response(source, { headers: { 'Content-Type': 'text/html' } });
    fetchMock.mockResolvedValueOnce(response()).mockResolvedValueOnce(response()).mockResolvedValueOnce(json({ location: '/msg?id=42' }));
    await mount({ path: '/add?id=42' });
    expect(host.textContent).toContain('另有 1 个附件保留原样');
    const reason = host.querySelector<HTMLInputElement>('input[name=reason]')!;
    expect(reason.closest('details')).toBeNull();
    await click('保存修改');
    expect(fetchMock).toHaveBeenCalledOnce();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(reason, '完善教程');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('重新读取');
    await click('恢复我的输入');
    expect(host.querySelector<HTMLInputElement>('input[name=reason]')?.value).toBe('完善教程');
    await click('保存修改');
    const data = fetchMock.mock.calls[2][1]?.body as FormData;
    expect(data.get('reason')).toBe('完善教程');
    expect(data.get('footer_files[]')).toBe('old');
    for (const key of ['remove_files[]', 'remove_images[]', 'bump', 'bump_notify_watchers']) expect(data.has(key)).toBe(false);
  });

  it('重读期间收到正文不可编辑的表单，重试成功后仍能恢复原文', async () => {
    const denied = new Response(editorHtml.replace('name="content"', 'name="content" readonly'), { headers: { 'Content-Type': 'text/html' } });
    fetchMock.mockResolvedValueOnce(html()).mockResolvedValueOnce(denied).mockResolvedValueOnce(html());
    await mount();
    await enterDraft('重载前文字');
    await click('重新读取');
    expect(button('重新读取').disabled).toBe(false);
    await click('重新读取');
    await click('恢复我的输入');
    expect(host.querySelector<HTMLTextAreaElement>('textarea[name=content]')!.value).toBe('重载前文字');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('发帖上传与正文保护', () => {
  const uploadForm = () => new Response(editorHtml.replace('</form>', '<input type="file" data-file-image></form>'), { headers: { 'Content-Type': 'text/html' } });
  const success = () => json({ kind: 'image', key: 'newimage', group: 71, url: '/image?id=newimage' });
  const content = () => host.querySelector<HTMLTextAreaElement>('textarea[name=content]')!;
  async function selectPhoto() {
    const input = host.querySelector<HTMLInputElement>('input[accept*="image/jpeg"]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' })] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  }

  it('上传核对成功后在选区后插入一次，保留原文、撤销和服务端分组', async () => {
    fetchMock.mockResolvedValueOnce(uploadForm()).mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(success()).mockResolvedValueOnce(success()).mockResolvedValueOnce(json({ location: '/msg?id=42' }));
    await mount();
    content().setSelectionRange(1, 3);
    await act(async () => content().dispatchEvent(new Event('click', { bubbles: true })));
    await selectPhoto();
    expect(content().value).toBe('服务器草稿');
    expect(button('发布帖子').disabled).toBe(true);
    await click('用原文件重试核对');
    const submitted = '服务器\n![图片](oo-image:newimage){center}\n草稿';
    expect(content().value).toBe(submitted);
    expect(host.querySelector('.oo-editor-upload')).toBeNull();
    const operation = (index: number) => (fetchMock.mock.calls[index][1]?.body as FormData).get('upload_operation');
    expect(operation(2)).toBe(operation(1));
    await selectPhoto();
    expect(content().value).toBe(submitted);
    expect(host.querySelectorAll('.oo-editor-asset')).toHaveLength(1);
    await click('撤销');
    expect(content().value).toBe('服务器草稿');
    await click('重做');
    expect(content().value).toBe(submitted);
    await click('发布帖子');
    const data = fetchMock.mock.calls[4][1]?.body as FormData;
    expect(data.get('content')).toBe(submitted);
    expect(data.get('img')).toBe('71');
  });

  it('草稿附件确认删除后，撤销其他文字操作不会复活失效引用', async () => {
    fetchMock.mockResolvedValueOnce(uploadForm()).mockResolvedValueOnce(success()).mockResolvedValueOnce(json({ ok: true }));
    await mount();
    await selectPhoto();
    expect(content().value).toContain('oo-image:newimage');
    await enterDraft(content().value + ' 补充');
    await click('移除photo.jpg');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await click('确认移除');
    expect(content().value).not.toContain('oo-image:newimage');
    expect(host.querySelector('.oo-editor-asset')).toBeNull();
    await click('撤销');
    expect(content().value.trim()).toBe('服务器草稿');
  });

  it('拒绝上传不残留待确认状态，不阻挡无修改返回', async () => {
    const rejected = new Response('{"error":"上传被拒绝"}', { status: 422, headers: { 'Content-Type': 'application/json' } });
    fetchMock.mockResolvedValueOnce(uploadForm()).mockResolvedValueOnce(rejected);
    const props = await mount();
    await selectPhoto();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('上传被拒绝');
    expect(host.querySelector('.oo-editor-upload')).toBeNull();
    expect(host.querySelector('.oo-editor-asset')).toBeNull();
    expect(button('发布帖子').disabled).toBe(false);
    await back('toolbar');
    expect(props.onBack).toHaveBeenCalledOnce();
  });

  it('正文满 40000 字时保留已上传附件卡，不错误提示重试上传', async () => {
    fetchMock.mockResolvedValueOnce(uploadForm()).mockResolvedValueOnce(success());
    await mount();
    const full = '文'.repeat(40000);
    await enterDraft(full);
    await selectPhoto();
    expect(content().value).toBe(full);
    expect(host.querySelector('.oo-editor-asset')?.textContent).toContain('photo.jpg');
    expect(host.querySelector('.oo-editor-sync')?.textContent).toContain('插入后正文会超过');
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(button('发布帖子').disabled).toBe(false);
  });
});
