import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForumPage, { type ForumPageProps } from './ForumPage';
import { parseAppPage, type AppPageData, type AppPageDiscussion, type AppPageSubmitResult } from '../lib/app-page';
import { type ZipUnlockContext, type ZipUnlockResult } from '../lib/coins';
import { downloadForumFile } from '../lib/native';

const mocks = vi.hoisted(() => ({ load: vi.fn(), submit: vi.fn(), discussion: vi.fn(), calendar: vi.fn(), zip: vi.fn() }));
vi.mock('../lib/app-page', async original => ({ ...await original<typeof import('../lib/app-page')>(), loadAppPage: mocks.load, submitAppPageForm: mocks.submit, loadAppPageDiscussion: mocks.discussion, loadAppPageCalendar: mocks.calendar }));
vi.mock('../lib/coins', async original => ({ ...await original<typeof import('../lib/coins')>(), submitZipUnlock: mocks.zip }));
vi.mock('../lib/native', async original => ({ ...await original<typeof import('../lib/native')>(), downloadForumFile: vi.fn() }));
vi.mock('konsta/react', () => ({ Button: ({ children, rounded: _rounded, tonal: _tonal, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean }) => createElement('button', { type: 'button', ...props }, children) }));

const accountA = { name: '账号 A', profileUrl: '/user?identity=fixture-account-a' };
const accountB = { name: '账号 B', profileUrl: '/user?identity=fixture-account-b' };
const path = '/account';
const attachment = '/attachment?id=' + 'a'.repeat(32);
let host: HTMLDivElement, root: Root, props: ForumPageProps;

function page(cost = 0): AppPageData {
  return parseAppPage(`<meta name="csrf-token" content="fixture-forum-identity-csrf"><details class="o-account"></details><span data-ob-balance>20</span><main><h1>合成资料页</h1><p>公共介绍</p>
    <form data-settings-form action="/actions/fixture-settings" method="post"><label>昵称<input name="nickname" value="服务器默认"></label><button type="submit">保存昵称</button><button type="submit" data-confirm="确认使用当前输入？">确认保存</button></form>
    <a data-ob-zip-dl data-cost="${cost}" data-file-name="fixture.zip" href="${attachment}">合成附件</a></main>`, path);
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) };
}
const zipResult = (context: ZipUnlockContext, ticket: string): ZipUnlockResult => ({ status: 'confirmed', context: { ...context, unlocked: true, cost: 0 }, balance: 19, downloadPath: attachment + '&dl=1&ticket=' + ticket, message: '合成回执' });
async function render(user: ForumPageProps['user']) { props = { ...props, user }; await act(async () => root.render(createElement(ForumPage, props))); }
const input = () => host.querySelector<HTMLInputElement>('input[name="nickname"]')!;
async function type(value: string) {
  expect(input()).not.toBeNull();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value); input().dispatchEvent(new Event('input', { bubbles: true })); });
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(node => node.textContent === text || node.getAttribute('aria-label') === text);
  expect(button, text).toBeDefined(); await act(async () => button!.click());
}
async function submit() { await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); }
const submitButton = () => host.querySelector<HTMLButtonElement>('form button[type="submit"]')!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', (_callback: FrameRequestCallback) => 1); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No real network in ForumPage identity tests'); }));
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  for (const mock of Object.values(mocks)) mock.mockReset();
  vi.mocked(downloadForumFile).mockReset();
  mocks.load.mockImplementation(async () => page());
  mocks.submit.mockResolvedValue({ kind: 'confirmed', message: '合成成功' });
  props = { path, user: accountA, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), onDownload: vi.fn() };
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('社区表单的账号归属', () => {
  it('同账号临时退出登录时隐藏旧表单，重新登录仍保留未保存输入', async () => {
    await render(accountA); await type('账号 A 未保存输入');
    await render(null);
    expect(host.querySelector('form')).toBeNull(); expect(host.textContent).not.toContain('账号 A 未保存输入');
    expect(host.textContent).toContain('公共介绍');
    await click('登录账号'); expect(props.onLogin).toHaveBeenCalledOnce();
    await click('合成附件 · 免费下载'); expect(props.onLogin).toHaveBeenCalledTimes(2); expect(mocks.zip).not.toHaveBeenCalled();
    await render(accountA);
    expect(input().value).toBe('账号 A 未保存输入'); expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('掉线后系统返回仍保护隐藏草稿，可继续登录恢复或明确放弃，不暴露旧内容', async () => {
    const back = async () => {
      const event = new Event('openorigin:back', { cancelable: true });
      await act(async () => { window.dispatchEvent(event); });
      expect(event.defaultPrevented).toBe(true);
    };
    await render(accountA); await type('掉线时仍须保护的私有输入'); await render(null);
    await back();
    expect(host.querySelector('[aria-label="离开未保存表单"]')).not.toBeNull();
    expect(host.querySelector('form')).toBeNull(); expect(host.textContent).not.toContain('掉线时仍须保护的私有输入');
    expect(props.onBack).not.toHaveBeenCalled();
    await click('继续登录'); expect(props.onLogin).toHaveBeenCalledOnce();
    await render(accountA); expect(input().value).toBe('掉线时仍须保护的私有输入');
    await render(null); await back(); await click('放弃输入并离开');
    expect(props.onBack).toHaveBeenCalledOnce(); expect(host.querySelector('[role="dialog"]')).toBeNull();
    await render(accountA); expect(input().value).toBe('服务器默认'); expect(mocks.submit).not.toHaveBeenCalled();
  });

  it.each(['confirmation', 'leave'] as const)('换账号清除旧输入和%s对话框，新账号返回不再提示旧草稿', async dialog => {
    await render(accountA); await type('账号 A 私有输入');
    if (dialog === 'confirmation') await click('确认保存'); else await click('返回');
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    await render(null); expect(host.querySelector('[role="dialog"]')).toBeNull();
    await render(accountB);
    expect(input().value).toBe('服务器默认'); expect(host.querySelector('[role="dialog"]')).toBeNull();
    await click('返回'); expect(props.onBack).toHaveBeenCalledOnce(); expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('旧账号的一次性结果在掉线期间隐藏，确认换账号后永久清除', async () => {
    mocks.submit.mockResolvedValue({ kind: 'confirmed', message: '账号 A 结果提示', details: ['fixture-account-a-private-result'] });
    await render(accountA); await submit();
    expect(host.textContent).toContain('fixture-account-a-private-result');
    await render(null);
    expect(host.textContent).not.toContain('fixture-account-a-private-result'); expect(host.textContent).not.toContain('账号 A 结果提示');
    await render(accountB); await render(accountA);
    expect(host.textContent).not.toContain('fixture-account-a-private-result'); expect(host.textContent).not.toContain('账号 A 结果提示');
  });

  it('初始访客仍可使用服务器公开的表单，不要求额外登录', async () => {
    mocks.submit.mockResolvedValue({ kind: 'navigate', location: '/about' });
    await render(null); await type('访客公开表单输入'); await submit();
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/about');
    expect(mocks.submit.mock.calls[0][2]).toEqual({ nickname: '访客公开表单输入' });
  });

  it('旧账号动作取消后的迟到结果和finally不能覆盖或解锁新账号动作', async () => {
    const first = deferred<AppPageSubmitResult>(), second = deferred<AppPageSubmitResult>();
    mocks.submit.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await render(accountA); await type('账号 A 输入'); await submit();
    const signal = mocks.submit.mock.calls[0][4].signal as AbortSignal;
    await render(null); await render(accountB); expect(signal.aborted).toBe(true);
    await type('账号 B 当前输入'); await submit();
    await act(async () => first.resolve({ kind: 'confirmed', message: '旧确认', details: ['旧结果'] }));
    expect(input().value).toBe('账号 B 当前输入'); expect(submitButton().disabled).toBe(true);
    expect(host.textContent).not.toContain('旧确认'); expect(host.textContent).not.toContain('旧结果');
    await submit(); expect(mocks.submit).toHaveBeenCalledTimes(2);
    await act(async () => second.resolve({ kind: 'confirmed', message: '新确认' }));
    expect(host.textContent).toContain('新确认'); expect(submitButton().disabled).toBe(false);
  });

  it.each(['discussion', 'calendar'] as const)('换账号取消%s展开，旧内容不显示且不影响新请求', async kind => {
    mocks.load.mockImplementation(async () => { const data = page(); data.nodes.push(kind === 'discussion' ? { key: 'remote', kind, label: '展开合成内容', discussionKey: 'fixture-remote' } : { key: 'remote', kind, label: '展开合成内容', calendarKey: 'fixture-remote' }); return data; });
    const first = deferred<AppPageDiscussion>(), second = deferred<AppPageDiscussion>();
    mocks[kind].mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await render(accountA); await click('展开合成内容');
    const signal = mocks[kind].mock.calls[0][2] as AbortSignal;
    await render(accountB); expect(signal.aborted).toBe(true); await click('展开合成内容');
    await act(async () => first.resolve({ nodes: [{ key: 'old', kind: 'text', runs: [{ text: '旧账号远程内容' }] }], forms: [] }));
    expect(host.textContent).not.toContain('旧账号远程内容');
    expect(host.querySelector<HTMLButtonElement>('.oo-forum-remote > button')!.disabled).toBe(true);
    await act(async () => second.resolve({ nodes: [{ key: 'new', kind: 'text', runs: [{ text: '新账号远程内容' }] }], forms: [] }));
    expect(host.textContent).toContain('新账号远程内容');
  });

  it('免费附件的在途回执随账号取消，旧完成不能下载或解锁新账号下载', async () => {
    const first = deferred<ZipUnlockResult>(), second = deferred<ZipUnlockResult>();
    mocks.zip.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await render(accountA); await click('合成附件 · 免费下载');
    const original = mocks.zip.mock.calls[0][0] as ZipUnlockContext, signal = mocks.zip.mock.calls[0][1].signal as AbortSignal;
    await render(accountB); expect(signal.aborted).toBe(true); await click('合成附件 · 免费下载');
    await act(async () => first.resolve(zipResult(original, 'fixture-old')));
    expect(props.onDownload).not.toHaveBeenCalled();
    expect(Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-forum-link')).find(button => button.textContent?.includes('合成附件'))!.disabled).toBe(true);
    await act(async () => second.resolve(zipResult(mocks.zip.mock.calls[1][0] as ZipUnlockContext, 'fixture-new')));
    expect(props.onDownload).toHaveBeenCalledExactlyOnceWith(attachment + '&dl=1&ticket=fixture-new', 'fixture.zip');
  });

  it('换账号取消ZIP支付确认，迟到回执不下载且不解锁新账号确认', async () => {
    mocks.load.mockImplementation(async () => page(1));
    const first = deferred<ZipUnlockResult>(), second = deferred<ZipUnlockResult>();
    mocks.zip.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await render(accountA); await click('合成附件 · 1 O币'); await click('确认支付 1 O币');
    const original = mocks.zip.mock.calls[0][0] as ZipUnlockContext, signal = mocks.zip.mock.calls[0][1].signal as AbortSignal;
    await render(accountB); expect(signal.aborted).toBe(true); expect(host.querySelector('[role="dialog"]')).toBeNull();
    await click('合成附件 · 1 O币'); await click('确认支付 1 O币');
    await act(async () => first.resolve(zipResult(original, 'fixture-old')));
    expect(downloadForumFile).not.toHaveBeenCalled(); expect(host.querySelector<HTMLButtonElement>('.oo-zip-primary')!.disabled).toBe(true);
    await act(async () => second.resolve(zipResult(mocks.zip.mock.calls[1][0] as ZipUnlockContext, 'fixture-new')));
    expect(downloadForumFile).toHaveBeenCalledExactlyOnceWith(attachment + '&dl=1&ticket=fixture-new', 'fixture.zip');
  });
});
