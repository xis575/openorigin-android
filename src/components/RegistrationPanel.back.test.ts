import { act, createElement, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RegistrationPanel, { type RegistrationPanelProps } from './RegistrationPanel';
import App from '../App';
import { loadHome, loadPosts, type HomeData } from '../lib/forum';
import { openForumPage } from '../lib/native';

vi.mock('../lib/forum', async original => ({ ...await original<typeof import('../lib/forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('./AuthPanel', () => ({ default: () => createElement('section', { 'aria-label': '合成登录入口' }, createElement('button', { onClick: () => openForumPage('/register') }, '去注册')) }));
vi.mock('konsta/react', () => {
  const frame = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  const button = ({ children, rounded: _rounded, tonal: _tonal, clear: _clear, inline: _inline, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean; clear?: boolean; inline?: boolean }) => createElement('button', { type: 'button', ...props }, children);
  return { App: frame, Page: frame, Navbar: frame, Button: button, Searchbar: frame };
});

const registerHtml = `<meta name="csrf-token" content="fixture-registration-back-csrf"><main><form method="post" action="/actions/register" data-auth-form>
  <input type="hidden" name="captcha_id" value="0123456789abcdef0123456789abcdef"><input type="hidden" name="_csrf" value="fixture-registration-back-csrf"><input type="hidden" name="operation_id" value="fixture-registration-operation"><input type="hidden" name="registration_mode" value="approval"><input type="hidden" name="registration_version" value="version-7">
  <label>邮箱<input name="email" type="email" required></label><label>昵称<input name="nickname" required></label><label>密码<input name="password" type="password" required></label><label>确认密码<input name="rpassword" type="password" required></label><label>介绍<textarea name="application" data-application-text data-application-min="0"></textarea></label>
  <label><input name="accept_rules" type="checkbox" required value="1">同意<a href="/about#about-rules">社区规则</a></label><label>验证码<input name="verify" required></label><img src="/captcha?challenge=0123456789abcdef0123456789abcdef" data-captcha-refresh="/captcha"><button type="submit">注册</button></form>
  <form method="post" action="/auth/github/start" data-github-form><input type="hidden" name="_csrf" value="fixture-registration-back-csrf"><input type="hidden" name="purpose" value="signup"><button type="submit">GitHub</button></form></main>`;
const html = () => new Response(registerHtml, { headers: { 'Content-Type': 'text/html' } });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const home: HomeData = { sections: [], latest: [], announcements: [], events: [], user: null };
const http = vi.fn<typeof fetch>();
let host: HTMLDivElement, root: Root;
let props: RegistrationPanelProps;
let parentBack = vi.fn((_event: Event) => {});
function deferred<T>() { let resolve!: (value: T) => void; return { promise: new Promise<T>(done => { resolve = done; }), resolve: (value: T) => resolve(value) }; }
async function mount(options: Partial<RegistrationPanelProps> = {}) {
  props = { onBack: vi.fn(), onLogin: vi.fn(), onSuccess: vi.fn(), onOpen: vi.fn(), ...options };
  await act(async () => root.render(createElement(RegistrationPanel, props)));
}
async function click(label: string) {
  const button = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(item => item.getAttribute('aria-label') === label || item.textContent === label);
  expect(button, label).toBeDefined(); await act(async () => button!.click());
}
async function enter(name: string, value: string) {
  const element = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value); element.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function submit() {
  for (const [name, value] of Object.entries({ email: 'fixture@example.test', nickname: '合成昵称', password: 'fixture-password', rpassword: 'fixture-password', verify: 'AB12' })) await enter(name, value);
  await act(async () => { host.querySelector<HTMLInputElement>('[name="accept_rules"]')!.click(); host.querySelector('img')!.dispatchEvent(new Event('load')); });
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
}
async function back() {
  const event = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
  await act(async () => { window.dispatchEvent(event); }); return event;
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', http);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  delete window.OpenOriginAndroid; delete (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive;
  http.mockReset(); http.mockImplementation(async (_url, options) => { if (options?.method === 'POST') throw new Error('Write response must be explicitly synthetic'); return html(); });
  vi.mocked(loadHome).mockReset(); vi.mocked(loadHome).mockResolvedValue(home); vi.mocked(loadPosts).mockReset(); vi.mocked(loadPosts).mockResolvedValue({ posts: [], hasNext: false });
  history.replaceState({ ooTab: 'profile', ooDepth: 0 }, '', '#profile');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  parentBack = vi.fn((_event: Event) => {}); window.addEventListener('openorigin:back', parentBack);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); window.removeEventListener('openorigin:back', parentBack);
  delete (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive;
  vi.unstubAllGlobals(); vi.restoreAllMocks();
});

describe('注册忙状态的系统返回保护', () => {
  it('注册POST在途时系统返回不取消提交，给出等待反馈，结束后恢复普通返回', async () => {
    const pending = deferred<Response>(); http.mockImplementation(async (_url, options) => options?.method === 'POST' ? pending.promise : html());
    await mount(); await submit();
    const writes = http.mock.calls.filter(([, options]) => options?.method === 'POST'); expect(writes).toHaveLength(1);
    const signal = writes[0][1]!.signal!;
    const event = await back();
    expect(event.defaultPrevented).toBe(true); expect(event.ooHandledByScreen).toBe(true); expect(parentBack).not.toHaveBeenCalled();
    expect(signal.aborted).toBe(false); expect(props.onBack).not.toHaveBeenCalled(); expect(host.textContent).toContain('请等待结果后再返回');
    await click('社区规则'); expect(props.onOpen).not.toHaveBeenCalled();
    await act(async () => pending.resolve(json({ ok: false, error: '请核对资料' }, 422)));
    expect(host.textContent).not.toContain('请等待结果后再返回');
    expect((await back()).defaultPrevented).toBe(false); expect(parentBack).toHaveBeenCalledOnce();
    await click('返回'); expect(props.onBack).toHaveBeenCalledOnce();
  });

  it('核验注册结果期间同样保留请求，核验结束后不再拦截', async () => {
    const beginGithub = vi.fn(); window.OpenOriginAndroid = { beginGithub, openPage: vi.fn(), share: vi.fn(), setTheme: vi.fn() };
    await mount(); http.mockResolvedValueOnce(json({ ok: true, authorize_url: 'https://github.com/login/oauth/authorize?client_id=fixture' }));
    await click('使用 GitHub 注册'); expect(beginGithub).toHaveBeenCalledOnce();
    const pending = deferred<HomeData>(); vi.mocked(loadHome).mockReturnValueOnce(pending.promise);
    await click('我已完成，查询状态');
    const signal = vi.mocked(loadHome).mock.calls[0][0]!;
    expect((await back()).ooHandledByScreen).toBe(true); expect(signal.aborted).toBe(false);
    await act(async () => pending.resolve(home));
    expect((await back()).defaultPrevented).toBe(false);
  });

  it('初始GET加载和空闲状态不接管系统返回，界面一次返回取消GET', async () => {
    const pending = deferred<Response>(); http.mockReturnValueOnce(pending.promise);
    await mount(); const signal = http.mock.calls[0][1]!.signal!;
    expect((await back()).defaultPrevented).toBe(false);
    await click('返回'); expect(props.onBack).toHaveBeenCalledOnce(); expect(signal.aborted).toBe(true);
    await act(async () => pending.resolve(html()));
  });

  it.each(['inactive', 'inert', 'hidden', 'native-detail'] as const)('%s覆盖注册页时不拦截忙状态返回', async mode => {
    const pending = deferred<Response>(); http.mockImplementation(async (_url, options) => options?.method === 'POST' ? pending.promise : html());
    await mount(); await submit();
    if (mode === 'inactive') await act(async () => root.render(createElement(RegistrationPanel, { ...props, active: false })));
    if (mode === 'inert') host.setAttribute('inert', '');
    if (mode === 'hidden') host.setAttribute('aria-hidden', 'true');
    if (mode === 'native-detail') (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive = false;
    const event = await back(); expect(event.defaultPrevented).toBe(false); expect(event.ooHandledByScreen).toBeUndefined(); expect(parentBack).toHaveBeenCalledOnce();
    await act(async () => pending.resolve(json({ ok: false, error: '合成拒绝' }, 422)));
  });

  it('从真实App登录入口进入注册，忙状态返回不误退回下层登录', async () => {
    const pending = deferred<Response>(); http.mockImplementation(async (_url, options) => options?.method === 'POST' ? pending.promise : html());
    history.replaceState({ ooTab: 'profile', ooDepth: 0 }, '', '#login');
    await act(async () => root.render(createElement(App)));
    await click('去注册'); expect(location.hash).toBe('#register'); expect(host.querySelector('[aria-label="合成登录入口"]')).toBeNull();
    await submit(); const signal = http.mock.calls.find(([, options]) => options?.method === 'POST')![1]!.signal!;
    expect((await back()).ooHandledByScreen).toBe(true);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(location.hash).toBe('#register'); expect(host.querySelector('.oo-registration')).not.toBeNull(); expect(signal.aborted).toBe(false);
    await act(async () => pending.resolve(json({ ok: false, error: '合成拒绝' }, 422)));
    await back(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(location.hash).toBe('#login'); expect(host.querySelector('.oo-registration')).toBeNull();
  });
});

describe('真实App注册资料与规则页往返', () => {
  it.each(['toolbar', 'android'] as const)('%s：阅读规则后保留同一注册组件与普通输入，关闭注册回原登录页', async method => {
    http.mockImplementation(async url => String(url).includes('/about') ? new Response('<main><h1>社区规则</h1><p>合成社区规则正文。</p></main>', { headers: { 'Content-Type': 'text/html' } }) : html());
    history.replaceState({ ooTab: 'profile', ooDepth: 0 }, '', '#login');
    await act(async () => root.render(createElement(App))); await click('去注册');
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    await enter('email', 'kept@example.test'); await enter('nickname', '保留昵称');
    await enter('password', 'memory-only-fixture-password'); await enter('verify', 'AB12');
    const registration = host.querySelector('.oo-registration');
    await click('社区规则');
    expect(host.querySelector('.oo-forum-page')?.textContent).toContain('合成社区规则正文');
    expect(host.querySelector('.oo-registration')).toBe(registration);
    expect(registration!.closest('[inert]')).not.toBeNull();
    expect(JSON.stringify(history.state)).not.toContain('memory-only-fixture-password');
    expect(storage).not.toHaveBeenCalled();
    if (method === 'toolbar') await act(async () => host.querySelector<HTMLButtonElement>('.oo-forum-toolbar button[aria-label="返回"]')!.click());
    else await back();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(location.hash).toBe('#register'); expect(host.querySelector('.oo-forum-page')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[name="email"]')!.value).toBe('kept@example.test');
    expect(host.querySelector<HTMLInputElement>('input[name="nickname"]')!.value).toBe('保留昵称');
    expect(registration!.closest('[inert]')).toBeNull();
    await click('返回'); await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(location.hash).toBe('#login'); expect(host.querySelector('.oo-registration')).toBeNull();
    expect(http.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('从规则页返回后，原注册页重新接管在途提交的系统返回', async () => {
    const pending = deferred<Response>();
    http.mockImplementation(async (url, options) => options?.method === 'POST' ? pending.promise : String(url).includes('/about') ? new Response('<main><h1>社区规则</h1><p>合成规则</p></main>', { headers: { 'Content-Type': 'text/html' } }) : html());
    history.replaceState({ ooTab: 'profile', ooDepth: 0 }, '', '#login');
    await act(async () => root.render(createElement(App))); await click('去注册'); await click('社区规则');
    await back(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    await submit();
    const signal = http.mock.calls.find(([, options]) => options?.method === 'POST')![1]!.signal!;
    expect((await back()).ooHandledByScreen).toBe(true); expect(signal.aborted).toBe(false);
    expect(location.hash).toBe('#register');
    await act(async () => pending.resolve(json({ ok: false, error: '合成拒绝' }, 422)));
  });
});
