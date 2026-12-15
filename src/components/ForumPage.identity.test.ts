import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForumPage, { type ForumPageProps } from './ForumPage';
import { AppPageError, parseAppPage, type AppPageData, type AppPageDiscussion, type AppPageSubmitResult } from '../lib/app-page';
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
  it('个人设置页内返回走上级，保护输入；放弃时清除草稿和原生文件选择', async () => {
    const data = page();
    data.title = '个人设置';
    data.nodes.unshift({ kind: 'back', label: '返回', key: 'settings-back' });
    data.forms[0].fields.push({ name: 'img', type: 'file', label: '头像图片', required: true, initial: '', disabled: false, readOnly: false, accept: 'image/*' });
    mocks.load.mockResolvedValue(data);
    await render(accountA);
    expect(host.querySelectorAll('button[aria-label="返回"]')).toHaveLength(1);
    const back = () => host.querySelector<HTMLButtonElement>('.oo-account-back')!;
    const file = host.querySelector<HTMLInputElement>('input[type=file]')!;
    const selected = new File(['fixture'], '头像.png', { type: 'image/png' });
    const clear = vi.fn();
    Object.defineProperties(file, { files: { configurable: true, value: [selected] }, value: { configurable: true, set: clear } });
    await act(async () => { file.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.textContent).toContain(selected.name);
    await act(async () => back().click());
    expect(props.onBack).not.toHaveBeenCalled();
    await click('继续填写');
    expect(host.textContent).toContain(selected.name);
    await click('清除选择');
    await act(async () => back().click());
    expect(props.onBack).toHaveBeenCalledOnce();
    await type('修改后的昵称');
    await act(async () => { file.dispatchEvent(new Event('change', { bubbles: true })); });
    clear.mockClear();
    await act(async () => back().click());
    await click('放弃输入并离开');
    expect(clear).toHaveBeenCalledWith('');
    expect(host.textContent).not.toContain(selected.name);
    expect(input().value).toBe('服务器默认');
    expect(props.onBack).toHaveBeenCalledTimes(2);
    expect(props.onNavigate).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('复制 UID 被拒绝时不把号码当作链接打开', async () => {
    const data = page();
    data.nodes.push({ kind: 'member-id', key: 'uid', uid: '005612', name: '合成昵称' });
    mocks.load.mockResolvedValue(data);
    const writeText = vi.fn().mockRejectedValue(new Error('rejected'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const opened = vi.fn();
    window.addEventListener('openorigin:content-link', opened);
    try {
      await render(accountA); await click('复制 UID');
      expect(writeText).toHaveBeenCalledExactlyOnceWith('005612');
      expect(opened).not.toHaveBeenCalled();
    } finally { window.removeEventListener('openorigin:content-link', opened); }
  });

  it.each(['discussion', 'calendar'] as const)('刷新中断%s且主页面刷新失败，仍可重试；过期登录不会卡在加载中', async kind => {
    const data = page();
    const label = '展开合成内容';
    data.nodes.push(kind === 'discussion' ? { kind, label, key: 'expand', discussionKey: 'test' } : { kind, label, key: 'expand', calendarKey: 'test' });
    mocks.load.mockResolvedValueOnce(data).mockRejectedValueOnce(new AppPageError('离线', 'network'));
    const first = deferred<AppPageDiscussion>();
    mocks[kind].mockReturnValueOnce(first.promise).mockRejectedValueOnce(new AppPageError('请登录', 'login_required'));
    await render(accountA); await click(label);
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(mocks[kind].mock.calls[0][2].aborted).toBe(true);
    expect(host.textContent).toContain('离线');
    await click(label);
    expect(mocks[kind]).toHaveBeenCalledTimes(2);
    expect(props.onLogin).toHaveBeenCalledOnce();
    await act(async () => first.resolve({ nodes: [], forms: [] }));
    expect(host.textContent).toContain('请登录');
  });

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

it('社区页面初次读取失败只提供一次重试，成功后移除刷新入口', async () => {
  mocks.load.mockRejectedValueOnce(new Error('网络中断'));
  await render(accountA);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('网络中断');
  const reloads = () => Array.from(host.querySelectorAll('button')).filter(button =>
    ['刷新页面数据', '重试', '重新读取'].includes(button.getAttribute('aria-label') || button.textContent || ''));
  expect(reloads()).toHaveLength(1);
  await click('重试');
  expect(mocks.load).toHaveBeenCalledTimes(2);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(reloads()).toHaveLength(0);
});

it('同账号重新读取时保留原页面，失效的提交入口不能提交；失败后原位重试', async () => {
  await render(accountA);
  const field = input();
  const retry = vi.fn();
  let fail!: (failure: Error) => void;
  mocks.load.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
  expect(input()).toBe(field);
  expect(submitButton().disabled).toBe(true);
  await submit();
  expect(mocks.submit).not.toHaveBeenCalled();
  await act(async () => fail(new Error('网络中断')));
  expect(input()).toBe(field);
  expect(host.querySelector('[role=alert]')?.textContent).toContain('网络中断');
  mocks.load.mockImplementationOnce(async () => { retry(); return page(); });
  await click('刷新页面数据');
  expect(retry).toHaveBeenCalledOnce();
  expect(host.querySelector('[role=alert]')).toBeNull();
  expect(submitButton().disabled).toBe(false);
});

it('消息中心的数量徽标和通知按钮保留真实目标，筛选不吞掉消息正文', async () => {
  props.path = '/notice';
  const result = parseAppPage(`<main><h1>消息中心</h1><nav><a href="/notice">全部通知<span>21</span></a>
    <a href="/notice?view=staff">站务通知<span>3</span></a></nav>
    <article class="o-message-item is-unread"><h2><a href="/msg?id=15">新回复</a></h2><p>消息详情</p></article></main>`, props.path);
  mocks.load.mockResolvedValueOnce(result);
  await render(accountA);
  expect(host.querySelector('[aria-current=page] .oo-hub-value')?.textContent).toBe('21');
  await click('站务通知3');
  expect(props.onNavigate).toHaveBeenCalledWith('/notice?view=staff');
  const card = host.querySelector<HTMLButtonElement>('.oo-forum-message-open')!;
  expect(card.textContent).toContain('消息详情');
  expect(card.textContent).toContain('查看帖子');
  await act(async () => card.click());
  expect(props.onNavigate).toHaveBeenCalledWith('/msg?id=15');
  expect(host.querySelector('.oo-forum-message.is-unread')?.textContent).toContain('消息详情');
});

it('站务卡片只使用一处真实详情入口，与分类按钮分开处理', async () => {
  props.path = '/notice?view=staff';
  props.onSelectSection = vi.fn();
  mocks.load.mockResolvedValueOnce(parseAppPage(`<main><h1>消息中心</h1>
    <nav><a href="/notice">全部通知</a><a href="/notice?view=staff">站务通知</a>
    <a href="/account?view=preferences">通知偏好</a></nav>
    <article class="o-message-item"><h2>站务通知标题</h2><p>正文说明</p>
    <footer><a href="/notice?view=staff&amp;id=41">查看通知 →</a></footer></article>
    <p><a href="/account?view=preferences">通知偏好</a></p></main>`, props.path));
  await render(accountA);
  expect(host.textContent?.match(/通知偏好/g)).toHaveLength(1);
  await click('全部通知');
  expect(props.onSelectSection).toHaveBeenCalledExactlyOnceWith('/notice');
  expect(props.onNavigate).not.toHaveBeenCalled();
  const buttons = host.querySelectorAll<HTMLButtonElement>('.oo-forum-message button');
  expect(buttons).toHaveLength(1);
  expect(buttons[0].textContent).toContain('正文说明');
  await act(async () => buttons[0].click());
  expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/notice?view=staff&id=41');
});

it('切换分类失败不把旧内容当作新页面分享；重试成功后恢复可用', async () => {
  props.path = '/notice';
  const notice = (label: string) => parseAppPage(`<main><h1>消息中心</h1><p>${label}</p></main>`, props.path);
  mocks.load.mockResolvedValueOnce(notice('原分类内容'));
  await render(accountA);
  props.path = '/notice?view=staff';
  mocks.load.mockRejectedValueOnce(new Error('网络中断'));
  await render(accountA);
  expect(host.textContent).toContain('原分类内容');
  const tools = () => host.querySelector<HTMLButtonElement>('[aria-label="页面操作"]')!;
  expect(tools().disabled).toBe(true);
  expect(host.querySelector('[role=alert]')?.textContent).toContain('仍显示上次的内容');
  mocks.load.mockResolvedValueOnce(notice('新站务内容'));
  await click('重试');
  expect(host.textContent).toContain('新站务内容');
  expect(host.textContent).not.toContain('原分类内容');
  expect(tools().disabled).toBe(false);
});

it('放弃草稿后继续原来的栏目切换，而不是多开详情', async () => {
  props.onSelectSection = vi.fn();
  const source = page();
  source.nodes.unshift({ key: 'sections', kind: 'navigation', variant: 'account', label: '账户导航', children: [],
    items: [{ label: '我的邀请', href: '/account?view=invites' }] });
  mocks.load.mockResolvedValueOnce(source);
  await render(accountA);
  await type('未提交的内容');
  await click('我的邀请');
  expect(props.onSelectSection).not.toHaveBeenCalled();
  await click('放弃输入并离开');
  expect(props.onSelectSection).toHaveBeenCalledExactlyOnceWith('/account?view=invites');
  expect(props.onNavigate).not.toHaveBeenCalled();
});

it('短选项使用可点选控件，禁用项、当前值和提交字段不变', async () => {
  const data = parseAppPage(`<meta name="csrf-token" content="test-only-placeholder"><main>
    <form data-settings-form method="post"><label>通知范围<select name="scope" required>
      <option value="public" selected>公开</option><option value="private">仅本人</option>
      <optgroup label="站务" disabled><option value="staff">仅站务</option></optgroup>
    </select></label><button type="submit">提交范围</button></form></main>`, props.path);
  mocks.load.mockResolvedValueOnce(data);
  await render(accountA);
  expect(host.querySelector('.oo-choice-group legend')?.textContent).toBe('通知范围 *');
  const options = host.querySelectorAll<HTMLInputElement>('input[name=scope]');
  expect(options[0].checked).toBe(true);
  expect(options[2].disabled).toBe(true);
  await act(async () => options[1].click());
  await submit();
  expect(mocks.submit.mock.calls[0][2]).toEqual({ scope: 'private' });
});

it('足迹整卡打开帖子；移除先针对标题确认，系统返回只取消弹窗', async () => {
  props.path = '/user?identity=a&view=history';
  const data = parseAppPage(`<meta name="csrf-token" content="synthetic-history"><main><h1>测试账号</h1>
    <article data-history-page-row="5"><h2>合成帖子</h2><a href="/msg?id=5">阅读帖子 →</a>
    <time>1分钟前</time><button data-history-page-remove="5">移除</button></article></main>`, props.path);
  mocks.load.mockResolvedValueOnce(data);
  await render(accountA);
  expect(host.querySelector('.oo-forum-toolbar')?.textContent).toContain('我的足迹');
  await act(async () => host.querySelector<HTMLButtonElement>('.oo-trail-open')!.click());
  expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=5');
  await click('移除');
  expect(host.querySelector('[role=dialog]')?.textContent).toContain('合成帖子');
  await act(async () => { window.dispatchEvent(new Event('openorigin:back', { cancelable: true })); });
  expect(host.querySelector('[role=dialog]')).toBeNull();
  expect(props.onBack).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

describe('意见箱逐条回复', () => {
  const thread = (id = '12'): AppPageDiscussion => {
    const composerKey = 'feedback-reply-7';
    return {
      composerKey,
      nodes: [
        { key: id, kind: 'group', feedbackReply: { id, author: '小白', op: true }, children: [
          { kind: 'text', key: 'author', runs: [{ text: '小白' }] },
          { kind: 'text', key: 'body', runs: [{ text: '讨论正文' }] },
        ] },
        { kind: 'form', key: 'editor', formKey: composerKey },
      ],
      forms: [{ key: composerKey, title: '参与讨论', fields: [
        { name: 'reply_to_id', type: 'select', label: '回复对象', required: false, disabled: false, readOnly: false, initial: '',
          options: [{ value: '', label: '回复建议', disabled: false }, { value: id, label: '回复 小白', disabled: false }] },
        { name: 'content', type: 'textarea', label: '回复建议', required: true, disabled: false, readOnly: false, initial: '', maxLength: 300 },
      ], buttons: [{ key: 'reply-submit', label: '发送回复', disabled: false }] }],
    };
  };
  const composer = () => host.querySelector<HTMLTextAreaElement>('.oo-box-compose textarea')!;
  async function write() {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer(), '保留文字');
      composer().dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  beforeEach(async () => {
    const data = page();
    data.nodes.push({ kind: 'discussion', label: '讨论 1', key: 'thread', discussionKey: 'discussion-7' });
    mocks.load.mockResolvedValue(data);
    mocks.discussion.mockResolvedValue(thread());
    await render(accountA); await click('讨论 1');
  });

  it('逐条选择回复对象，收起再打开保留目标和输入，提交只发当前 ID', async () => {
    expect(host.querySelector('.oo-box-compose select')).toBeNull();
    await click('回复 小白'); expect(document.activeElement).toBe(composer());
    await write(); expect(host.textContent).toContain('4 / 300');
    await click('收起讨论'); expect(composer()).toBeNull();
    expect(host.textContent).toContain('草稿');
    await click('讨论 1'); expect(mocks.discussion).toHaveBeenCalledOnce();
    expect(composer().value).toBe('保留文字');
    await click('发送回复');
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit.mock.calls[0].slice(1, 4)).toEqual(['feedback-reply-7', { content: '保留文字', reply_to_id: '12' }, 'reply-submit']);
    await click('关闭操作提示'); expect(host.querySelector('.oo-forum-notice')).toBeNull();
  });

  it('刷新后若目标已消失，禁止静默改发给别人，仍可保留正文取消引用', async () => {
    await click('回复 小白'); await write();
    mocks.discussion.mockResolvedValue(thread('13'));
    await click('刷新讨论');
    expect(host.textContent).toContain('回复对象已不可用');
    await click('发送回复'); expect(mocks.submit).not.toHaveBeenCalled();
    await click('取消回复对象'); expect(composer().value).toBe('保留文字');
    await click('发送回复');
    expect(mocks.submit.mock.calls[0][2]).toEqual({ content: '保留文字', reply_to_id: '' });
  });

  it('访客只能阅读讨论，未提供回复表单时不显示回复控件', async () => {
    const data = thread();
    mocks.discussion.mockResolvedValue({ nodes: data.nodes.slice(0, 1), forms: [] });
    await click('刷新讨论');
    expect(host.textContent).toContain('讨论正文');
    expect(composer()).toBeNull();
    expect(host.querySelector('.oo-box-actions button')).toBeNull();
  });
});
