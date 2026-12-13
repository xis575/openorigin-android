import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import AuthPanel from '../components/AuthPanel';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, authRequestPath, loadLoginSession, parseGithubResponse, parseLoginPage, parseLoginResponse, refreshLoginCaptcha, startGithubLogin, submitPasswordLogin } from './auth';
import { loadHome, type HomeData } from './forum';

vi.mock('./forum', () => ({ loadHome: vi.fn() }));

// Deliberately synthetic values: tests never obtain a live cookie, token or password.
const csrf = 'b'.repeat(64);
const challenge = 'a'.repeat(32);
const testPassword = 'test-only-not-a-real-password';
const credentials = { identifier: 'test@example.test', password: testPassword, verify: 'ABCD' };
const home: HomeData = { sections: [], latest: [], announcements: [], events: [], user: { name: 'Test user', profileUrl: '/user?identity=test' } };
const loginHtml = `<html><head><meta name="csrf-token" content="${csrf}"></head><body><main>
  <form data-auth-form action="/actions/login" method="post">
    <input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="captcha_id" value="${challenge}">
    <input type="hidden" name="login_method" value="auto"><input type="hidden" name="return_to" value="">
    <label data-login-label>邮箱 / UID</label><input name="identifier" placeholder="邮箱或 UID">
    <img src="/captcha?challenge=${challenge}" data-captcha-refresh="/captcha">
  </form>
  <form data-github-form action="/auth/github/start" method="post">
    <input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="purpose" value="recover"><input type="hidden" name="return_path" value="/setup">
  </form>
  <form data-github-form action="/auth/github/start" method="post">
    <input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="purpose" value="signin"><input type="hidden" name="return_path" value="/setup">
  </form>
</main></body></html>`;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const fetchMock = vi.fn<typeof fetch>();
function authFailure(run: () => unknown): AuthError {
  try { run(); }
  catch (error) { expect(error).toBeInstanceOf(AuthError); return error as AuthError; }
  throw new Error('Expected the invalid auth result to throw');
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(loadHome).mockReset().mockResolvedValue(home);
});
afterEach(() => vi.unstubAllGlobals());

describe('App 内登录的真实表单契约', () => {
  it('读取密码登录字段，并选择 signin 而非 recover GitHub 表单', () => {
    const session = parseLoginPage(loginHtml);
    expect(session.action).toBe('/actions/login');
    expect(session.hidden).toMatchObject({ _csrf: csrf, captcha_id: challenge, login_method: 'auto', return_to: '' });
    expect(session.identifierLabel).toBe('邮箱 / UID');
    expect(session.github?.hidden).toMatchObject({ purpose: 'signin', return_path: '/setup' });
    expect(new URL(session.captchaUrl, 'https://openorigin.link').searchParams.get('challenge')).toBe(challenge);
  });

  it.each([true, false])('找回账号仅在服务器提供独立表单时显示和启动：%s', async present => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const beginGithub = vi.fn();
    vi.stubGlobal('OpenOriginAndroid', { beginGithub });
    const page = present ? loginHtml : loginHtml.replace('value="recover"', 'value="unavailable"');
    const url = 'https://github.com/login/oauth/authorize?client_id=fixture';
    fetchMock.mockResolvedValueOnce(new Response(page, { headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValueOnce(json({ ok: true, authorize_url: url }));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(AuthPanel, { onClose: vi.fn(), onSuccess: vi.fn() })));
      const button = Array.from(host.querySelectorAll('button')).find(item => item.textContent === '通过 GitHub 找回账号');
      expect(host.textContent).toContain('使用 GitHub 登录');
      expect(Boolean(button)).toBe(present);
      expect(fetchMock).toHaveBeenCalledOnce();
      if (present) {
        await act(async () => button!.click());
        const body = fetchMock.mock.calls[1][1]?.body as FormData;
        expect(Object.fromEntries(body.entries())).toEqual({ _csrf: csrf, purpose: 'recover', return_path: '/setup' });
        expect(beginGithub).toHaveBeenCalledExactlyOnceWith(url);
      } else {
        await expect(startGithubLogin(parseLoginPage(page), undefined, 'recover')).rejects.toMatchObject({ code: 'invalid_page' });
        expect(beginGithub).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledOnce();
      }
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('刷新验证码只更换 challenge，不修改原会话或提交请求', () => {
    const session = parseLoginPage(loginHtml);
    const refreshed = refreshLoginCaptcha(session);
    expect(refreshed.hidden.captcha_id).toMatch(/^[a-f\d]{32}$/);
    expect(refreshed.hidden.captcha_id).not.toBe(challenge);
    expect(session.hidden.captcha_id).toBe(challenge);
    const url = new URL(refreshed.captchaUrl, 'https://openorigin.link');
    expect(url.pathname.endsWith('/captcha')).toBe(true);
    expect(url.searchParams.get('challenge')).toBe(refreshed.hidden.captcha_id);
    expect(url.searchParams.get('r')).toMatch(/^\d+$/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('仅接受明确的同源成功跳转，并识别已登录或变化的登录页', () => {
    expect(parseLoginResponse(200, { ok: true, redirect: '/' })).toEqual({ redirect: '/' });
    for (const redirect of ['//evil.test/', '/\\evil.test/', 'https://evil.test/', 'javascript:alert(1)']) {
      expect(() => parseLoginResponse(200, { ok: true, redirect })).toThrow(AuthError);
    }
    expect(() => parseLoginResponse(200, { ok: true })).toThrow(AuthError);
    expect(() => parseLoginPage(loginHtml.replace('data-auth-form', 'changed-form'))).toThrow(AuthError);
    expect(authFailure(() => parseLoginPage('<details class="o-account"></details>'))).toMatchObject({ code: 'already_authenticated' });
  });

  it('保留字段错误及限流时间，并移除服务端错误中回显的秘密值', () => {
    const error = authFailure(() => parseLoginResponse(400, { ok: false, error: `invalid: ${testPassword} ${csrf}`, field: 'password' }, null, [testPassword, csrf]));
    expect(error).toMatchObject({ field: 'password' });
    expect(error.message).not.toContain(testPassword);
    expect(error.message).not.toContain(csrf);
    expect(authFailure(() => parseLoginResponse(429, { ok: false, error: '操作过于频繁' }, '17'))).toMatchObject({ code: 'rate_limited', retryAfter: 17 });
  });

  it('GitHub 只接受精确 HTTPS OAuth 地址或站点既有后续路径', () => {
    const url = 'https://github.com/login/oauth/authorize?client_id=test-only&state=local-only';
    expect(parseGithubResponse(200, { ok: true, authorize_url: url })).toEqual({ kind: 'authorize', url });
    for (const invalid of ['https://github.com.evil.test/login/oauth/authorize', 'https://github.com/login', 'http://github.com/login/oauth/authorize', 'https://user:pass@github.com/login/oauth/authorize', 'https://github.com/login/oauth/authorize#fragment']) {
      expect(() => parseGithubResponse(200, { ok: true, authorize_url: invalid })).toThrow(AuthError);
    }
    expect(parseGithubResponse(200, { ok: true, location: '/setup' })).toEqual({ kind: 'complete', location: '/setup' });
    expect(() => parseGithubResponse(200, { ok: true, location: '/unrecognized' })).toThrow(AuthError);
  });

  it('模拟密码提交保留原字段与同源 Cookie，并以主页登录态确认成功', async () => {
    const session = parseLoginPage(loginHtml);
    fetchMock.mockImplementation(async (input, options) => {
      expect(input).toBe(authRequestPath('/actions/login'));
      expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store' });
      const body = options?.body as FormData;
      expect(body.get('password')).toBe(testPassword);
      expect(body.get('_csrf')).toBe(csrf);
      expect(body.get('captcha_id')).toBe(challenge);
      expect(body.get('identifier')).toBe(credentials.identifier);
      return json({ ok: true, redirect: '/' });
    });
    await expect(submitPasswordLogin(session, credentials)).resolves.toMatchObject({ authenticated: true, home });
    vi.mocked(loadHome).mockResolvedValue({ ...home, user: null });
    await expect(submitPasswordLogin(session, credentials)).rejects.toMatchObject({ code: 'uncertain' });
  });

  it('模拟 GitHub POST 保留 purpose/return_path，输出可交给原生桥的地址', async () => {
    const url = 'https://github.com/login/oauth/authorize?client_id=test-only&state=local-only';
    fetchMock.mockImplementation(async (input, options) => {
      expect(input).toBe(authRequestPath('/auth/github/start'));
      expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', redirect: 'error' });
      const body = options?.body as FormData;
      expect(body.get('purpose')).toBe('signin');
      expect(body.get('return_path')).toBe('/setup');
      return json({ ok: true, authorize_url: url });
    });
    await expect(startGithubLogin(parseLoginPage(loginHtml))).resolves.toEqual({ kind: 'authorize', url });
  });

  it('GET 登录页允许同源跳转，加载表单失败时不执行远程脚本或提交凭据', async () => {
    fetchMock.mockImplementation(async (input, options) => {
      expect(input).toBe(authRequestPath('/login'));
      expect(options).toMatchObject({ credentials: 'same-origin', mode: 'same-origin', redirect: 'follow' });
      expect(options?.body).toBeUndefined();
      return new Response(loginHtml, { headers: { 'Content-Type': 'text/html' } });
    });
    await expect(loadLoginSession()).resolves.toMatchObject({ action: '/actions/login' });
    fetchMock.mockResolvedValue(new Response('maintenance', { status: 503 }));
    await expect(loadLoginSession()).rejects.toBeInstanceOf(AuthError);
  });
});
