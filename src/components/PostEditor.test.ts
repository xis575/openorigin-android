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

    const event = await back('android');
    expect(event?.defaultPrevented).toBe(true);
    expect(props.onBack).not.toHaveBeenCalled();
    expect(signal.aborted).toBe(false);
    expect(host.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => pending.resolve(json({ location: '/msg?id=42', message: '已发布' })));
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=42');
    expect(props.onBack).not.toHaveBeenCalled();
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
