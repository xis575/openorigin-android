import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostReader from './PostReader';
import { parseTopicActionContext, type TopicActionContext, type TopicActionResult } from '../lib/community-actions';
import type { HomeData } from '../lib/forum';
import type { ReaderPost } from '../lib/post';

const mocks = vi.hoisted(() => ({ load: vi.fn(), action: vi.fn(), upload: vi.fn() }));
vi.mock('../lib/post', async original => ({ ...await original<typeof import('../lib/post')>(), loadPost: mocks.load }));
vi.mock('../lib/community-actions', async original => ({
  ...await original<typeof import('../lib/community-actions')>(), performTopicAction: mocks.action, uploadTopicReplyImage: mocks.upload,
}));
vi.mock('konsta/react', async () => {
  const React = await import('react');
  return { Button: ({ children, rounded: _rounded, tonal: _tonal, inline: _inline, clear: _clear, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean; inline?: boolean; clear?: boolean }) => React.createElement('button', { type: 'button', ...props }, children) };
});
const accountA = { name: '账号 A', profileUrl: '/user?identity=account-a' };
const accountB = { name: '账号 B', profileUrl: '/user?identity=account-b' };
const path = '/msg?id=42';
let host: HTMLDivElement, root: Root;
function context(): TopicActionContext {
  return parseTopicActionContext(`<meta name="csrf-token" content="fixture-reader-identity-csrf"><details class="o-account"></details>
    <article class="o-op-card"><form data-v2-form action="/actions/community"><input name="action" value="react"><input name="id" value="42"><input name="desired_state" value="1"><input name="expected_visibility_version" value="7"><button type="submit" aria-pressed="false">赞</button></form></article>
    <form data-v2-form data-reply-compose action="/actions/community"><input name="action" value="site_reply"><input name="id" value="42"><input name="parent_id" value="0"><input name="quote_type" value=""><input name="quote_id" value="0"><input name="operation_id" value="fixture-reader-operation"><input name="image_draft" value="fixture-reader-draft"><input name="expected_visibility_version" value="7"><input type="file" data-reply-image-input><textarea name="reply" maxlength="500"></textarea><button type="submit">发表</button></form>`, path);
}
function post(): ReaderPost {
  return { status: 'ready', sourcePath: path, id: '42', title: '合成帖子', html: '<p>正文</p>', tags: [], attachments: [], repliesKnown: true, commentsNeedLogin: false, replies: [], actionContext: context() };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) };
}
const result = (actionContext: TopicActionContext, message: string): TopicActionResult => ({ status: 'confirmed', action: 'like', context: actionContext, message, active: true, count: 3, refreshRequired: false });
async function render(user: HomeData['user']) { await act(async () => root.render(createElement(PostReader, { path, user, onBack: vi.fn(), onLogin: vi.fn() }))); }
const like = () => host.querySelector<HTMLButtonElement>('[aria-label="点赞帖子"]')!;
async function openReply() { await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!.click()); }
async function input(value: string) {
  const element = host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function image(name: string) {
  const element = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  await act(async () => { Object.defineProperty(element, 'files', { configurable: true, value: [new File(['fixture'], name, { type: 'image/png' })] }); element.dispatchEvent(new Event('change', { bubbles: true })); });
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No real network in reader identity tests'); }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; }); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() }); Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:fixture-reply-preview') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.load.mockImplementation(async () => post()); mocks.upload.mockImplementation(async (_context, item) => { item.state = 'done'; });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('帖子回复草稿的账号隔离与动作归属', () => {
  it('同账号临时掉线再登录保留正文及图片，不额外发表', async () => {
    await render(accountA); await openReply(); await input('账号 A 未发表的文字'); await image('account-a.png');
    await render(null); await render(accountA);
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!.value).toBe('账号 A 未发表的文字');
    expect(host.querySelector<HTMLImageElement>('.oo-reader-reply-images img')!.alt).toBe('account-a.png');
    expect(mocks.action).not.toHaveBeenCalled(); expect(mocks.upload).toHaveBeenCalledOnce(); expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('确认换账号后移除旧正文、图片预览与编辑面板，新建回复为空', async () => {
    await render(accountA); await openReply(); await input('账号 A 私密文字'); await image('private-a.png');
    await render(null); await render(accountB);
    expect(host.querySelector('.oo-reader-action-panel')).toBeNull(); expect(host.querySelector('.oo-reader-reply-images')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:fixture-reply-preview');
    await openReply(); expect(host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!.value).toBe('');
    expect(mocks.action).not.toHaveBeenCalled(); expect(mocks.upload).toHaveBeenCalledOnce();
  });

  it('旧账号动作迟到 finally 不解锁新账号正在进行的动作', async () => {
    const first = deferred<TopicActionResult>(), second = deferred<TopicActionResult>();
    mocks.action.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await render(accountA); await act(async () => like().click());
    const originalContext = mocks.action.mock.calls[0][0] as TopicActionContext;
    const oldSignal = mocks.action.mock.calls[0][3] as AbortSignal;
    await render(accountB); expect(oldSignal.aborted).toBe(true); expect(like().disabled).toBe(false);
    await act(async () => like().click());
    await act(async () => first.resolve(result(originalContext, '旧账号确认')));
    expect(like().disabled).toBe(true); expect(host.textContent).not.toContain('旧账号确认');
    await act(async () => like().click()); expect(mocks.action).toHaveBeenCalledTimes(2);
    await act(async () => second.resolve(result(mocks.action.mock.calls[1][0] as TopicActionContext, '新账号确认')));
    expect(like().disabled).toBe(false); expect(host.textContent).toContain('新账号确认');
  });

  it('旧账号上传结束不能清掉新账号上传的锁和控制器', async () => {
    const first = deferred<void>(), second = deferred<void>();
    mocks.upload.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await render(accountA); await openReply(); await image('account-a.png');
    const oldSignal = mocks.upload.mock.calls[0][2] as AbortSignal;
    await render(accountB); expect(oldSignal.aborted).toBe(true);
    await openReply(); await image('account-b.png');
    const currentSignal = mocks.upload.mock.calls[1][2] as AbortSignal;
    await act(async () => first.resolve());
    expect(like().disabled).toBe(true); expect(currentSignal.aborted).toBe(false);
    expect(host.querySelector<HTMLImageElement>('.oo-reader-reply-images img')!.alt).toBe('account-b.png');
    await act(async () => second.resolve()); expect(like().disabled).toBe(false);
  });

  it('同账号重登时取消的旧动作不令界面永久忙碌', async () => {
    const first = deferred<TopicActionResult>(); mocks.action.mockReturnValueOnce(first.promise);
    await render(accountA); await openReply(); await input('继续保留'); await act(async () => like().click());
    const originalContext = mocks.action.mock.calls[0][0] as TopicActionContext;
    await render(null); await render(accountA);
    expect(like().disabled).toBe(false);
    await act(async () => first.resolve(result(originalContext, '迟到确认')));
    expect(host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!.value).toBe('继续保留');
    expect(host.textContent).not.toContain('迟到确认');
  });
});
