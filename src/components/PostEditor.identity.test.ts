import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostEditor, { type PostEditorProps } from './PostEditor';

const accountA = { name: '账号 A', profileUrl: '/user?identity=account-a' };
const accountB = { name: '账号 B', profileUrl: '/user?identity=account-b' };
const fetchMock = vi.fn<typeof fetch>();
let host: HTMLDivElement;
let root: Root;
let props: PostEditorProps;
function html(body: string) {
  return new Response(`<meta name="csrf-token" content="fixture-editor-identity-csrf"><form data-editor action="/actions/community" method="post">
    <input type="hidden" name="action" value="post"><input type="hidden" name="id" value="0"><input type="hidden" name="draft_revision" value="7"><input type="hidden" name="img" value="0">
    <label>标题<input name="title" value="合成标题" required></label><label>正文<textarea name="content" required>${body}</textarea></label><button type="submit">发布帖子</button></form>`,
    { headers: { 'Content-Type': 'text/html' } });
}
async function render(user: PostEditorProps['user']) {
  props = { ...props, user };
  await act(async () => root.render(createElement(PostEditor, props)));
}
async function input(value: string) {
  const element = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!;
  expect(element).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset(); fetchMock.mockImplementation(async () => { throw new Error('Unexpected network in editor identity test'); });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  props = { path: '/add', user: accountA, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn() };
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('编辑器按确认账号隔离', () => {
  it('同账号重登隐藏期间不暴露输入，返回后保留未保存正文', async () => {
    fetchMock.mockResolvedValueOnce(html('服务器 A 草稿'));
    await render(accountA); await input('账号 A 未保存的文字');
    await render(null);
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).not.toContain('账号 A 未保存的文字');
    expect(host.textContent).toContain('登录后继续');
    await render(accountA);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('账号 A 未保存的文字');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('换账号丢弃旧输入、撤销记录和恢复入口，读取新账号草稿', async () => {
    fetchMock.mockResolvedValueOnce(html('服务器 A 草稿')).mockResolvedValueOnce(html('服务器 B 草稿'));
    await render(accountA); await input('账号 A 未保存的私密文字');
    await render(null); await render(accountB);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('服务器 B 草稿');
    expect(host.textContent).not.toContain('账号 A 未保存的私密文字');
    expect(host.textContent).not.toContain('恢复我的输入');
    expect(host.querySelector<HTMLButtonElement>('[aria-label="撤销"]')!.disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('快速双提交仍只保留一个请求，换账号取消它且迟到确认不覆盖新输入', async () => {
    let finish!: (response: Response) => void;
    fetchMock.mockResolvedValueOnce(html('服务器 A 草稿')).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(html('服务器 B 草稿'));
    await render(accountA); await input('账号 A 发布中的文字');
    await act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const signal = fetchMock.mock.calls[1][1]!.signal!;
    await render(accountB);
    expect(signal.aborted).toBe(true);
    await input('账号 B 当前输入');
    await act(async () => finish(new Response(JSON.stringify({ location: '/msg?id=42' }), { headers: { 'Content-Type': 'application/json' } })));
    expect(props.onNavigate).not.toHaveBeenCalled();
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="正文"]')!.value).toBe('账号 B 当前输入');
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });
});
