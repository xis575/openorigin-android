import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import RegistrationPanel from '../components/RegistrationPanel';
import { RegistrationError, buildRegistrationData, loadRegistrationPage, parseRegistrationPage, parseRegistrationPoll, parseRegistrationResponse, pollRegistrationStatus, refreshRegistrationCaptcha, registrationMeaningfulLength, registrationPollDelay, startRegistrationGithub, submitRegistrationForm, watchRegistrationStatus, type RegistrationForm, type RegistrationValues } from './registration';

// Independently authored fixtures mirror public form/security.js contracts.
// No request in this suite reaches the forum or creates an account.
const csrf = 'csrf-fixture-token-123456';
const challenge = '0123456789abcdef0123456789abcdef';
function registerHtml(options: { minimum?: number; extra?: string; checked?: boolean } = {}): string {
  return `<meta name="csrf-token" content="${csrf}"><main><form method="post" action="/actions/register" data-auth-form>
    <input type="hidden" name="captcha_id" value="${challenge}"><input type="hidden" name="_csrf" value="${csrf}">
    <input type="hidden" name="operation_id" value="operation-fixture-1"><input type="hidden" name="registration_mode" value="approval">
    <input type="hidden" name="registration_version" value="version-7"><input type="hidden" name="future_nonce" value="keep-this-exactly">
    <input type="hidden" name="extra_flag" value="a"><input type="hidden" name="extra_flag" value="b">
    <label for="email">邮箱</label><input id="email" name="email" type="email" required maxlength="254">
    <label for="nickname">昵称</label><input id="nickname" name="nickname" required maxlength="32">
    <label for="invitation">邀请码（选填）</label><input id="invitation" name="invitation" maxlength="100" value="INVITE42">
    <label for="password">密码</label><input id="password" name="password" type="password" required placeholder="8–72 字节" autocomplete="new-password">
    <label for="confirm">确认密码</label><input id="confirm" name="rpassword" type="password" required>
    <label for="application">个人介绍</label><textarea id="application" name="application" data-application-text data-application-min="${options.minimum || 0}" maxlength="3000"></textarea>
    <label><input name="accept_rules" type="checkbox" value="1" required ${options.checked ? 'checked' : ''}>同意<a href="/about#about-rules">社区规则</a></label>
    <label for="verify">验证码</label><input id="verify" name="verify" required maxlength="8">
    <img src="/captcha?challenge=${challenge}" data-captcha-refresh="/captcha">
    ${options.extra || ''}<button type="submit">注册</button></form>
    <form method="post" action="/auth/github/start" data-github-form><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="purpose" value="signup"><input type="hidden" name="return_path" value="/register?status=1"><button type="submit">使用 GitHub 注册</button></form></main>`;
}
function queryHtml(): string {
  return `<form class="o-application-query" data-auth-form action="/actions/login" method="post">
    <input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="login_method" value="email">
    <label>注册邮箱<input type="email" name="identifier" required maxlength="254"></label><label>密码<input type="password" name="password" required></label>
    <label>验证码<input name="verify" required><img data-captcha-refresh="/captcha" src="/captcha?challenge=${challenge}"></label><button type="submit">查询 / 登录</button></form>`;
}
function getForm(html = registerHtml(), path = '/register'): RegistrationForm { const view = parseRegistrationPage(html, path); if (view.kind !== 'form') throw new Error('Expected form'); return view.form; }
const values: RegistrationValues = { email: 'member@example.test', nickname: '测试成员', invitation: 'INVITE42', password: 'private-fixture-pass', rpassword: 'private-fixture-pass', application: '介绍技术兴趣', verify: 'AB12' };
function response(payload: unknown, status = 200, contentType = 'application/json', extra: Record<string, string> = {}): Response {
  return { ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': contentType, ...extra }), text: async () => typeof payload === 'string' ? payload : JSON.stringify(payload) } as Response;
}

let uiRoot: Root | null = null;
let uiContainer: HTMLDivElement | null = null;
afterEach(async () => { if (uiRoot) { await act(async () => uiRoot?.unmount()); uiRoot = null; } uiContainer?.remove(); uiContainer = null; vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('注册完整表单与提交边界', () => {
  it('读取全部真实字段和隐藏字段，保留重复隐藏项与原 GitHub purpose', () => {
    const form = getForm();
    expect(form.action).toBe('/actions/register');
    expect(form.controls.map((field) => field.name)).toEqual(['email', 'nickname', 'invitation', 'password', 'rpassword', 'application', 'accept_rules', 'verify']);
    expect(form.hidden.filter(([name]) => name === 'extra_flag')).toEqual([['extra_flag', 'a'], ['extra_flag', 'b']]);
    expect(form.controls.find((field) => field.name === 'invitation')?.initialValue).toBe('INVITE42');
    expect(form.github?.hidden).toContainEqual(['purpose', 'signup']);
    expect(form.rules).toEqual([{ label: '社区规则', href: '/about#about-rules' }]);
  });

  it('即使原 HTML 有 checked，也不默认接受规则，未主动同意时不发请求', async () => {
    const request = vi.fn(); vi.stubGlobal('fetch', request);
    const form = getForm(registerHtml({ checked: true }));
    expect(form.controls.find((field) => field.name === 'accept_rules')?.initialValue).toBe('');
    await expect(submitRegistrationForm(form, values, false)).rejects.toMatchObject({ code: 'invalid_field', field: 'accept_rules' });
    expect(request).not.toHaveBeenCalled();
  });

  it('主动提交时原样携带隐藏校验、邀请码、申请、确认密码和规则值', async () => {
    const request = vi.fn().mockResolvedValue(response({ ok: true, redirect: '/register?status=1' })); vi.stubGlobal('fetch', request);
    const store = vi.spyOn(Storage.prototype, 'setItem');
    await expect(submitRegistrationForm(getForm(), values, true)).resolves.toEqual({ redirect: '/register?status=1' });
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/actions/register')).toBe(true); expect(options.method).toBe('POST'); expect(options.redirect).toBe('error'); expect(options.credentials).toBe('same-origin');
    const body = options.body as FormData;
    expect(body.get('_csrf')).toBe(csrf); expect(body.get('operation_id')).toBe('operation-fixture-1'); expect(body.get('registration_mode')).toBe('approval'); expect(body.get('registration_version')).toBe('version-7'); expect(body.get('future_nonce')).toBe('keep-this-exactly');
    expect(body.getAll('extra_flag')).toEqual(['a', 'b']); expect(body.get('invitation')).toBe('INVITE42'); expect(body.get('application')).toBe(values.application); expect(body.get('password')).toBe(values.password); expect(body.get('rpassword')).toBe(values.password); expect(body.get('accept_rules')).toBe('1');
    expect(store).not.toHaveBeenCalled();
  });

  it('密码按 UTF-8 字节及确认值校验，申请按原脚本的字母/数字计数', () => {
    const form = getForm(registerHtml({ minimum: 50 }));
    expect(registrationMeaningfulLength(' A，1 中🙂 ')).toBe(3);
    expect(() => buildRegistrationData(form, { ...values, application: '技'.repeat(49) + '！' }, true)).toThrow();
    expect(() => buildRegistrationData(form, { ...values, application: '技'.repeat(50), password: 'é'.repeat(4), rpassword: 'é'.repeat(4) }, true)).not.toThrow();
    expect(() => buildRegistrationData(form, { ...values, application: '技'.repeat(50), password: 'a'.repeat(73), rpassword: 'a'.repeat(73) }, true)).toThrow();
    expect(() => buildRegistrationData(getForm(), { ...values, rpassword: 'different' }, true)).toThrow('不一致');
  });

  it('验证码刷新只换原 challenge，不替换 operation/version 或普通字段初值', () => {
    const form = getForm(); const next = refreshRegistrationCaptcha(form);
    expect(next.hidden.find(([name]) => name === 'captcha_id')?.[1]).toMatch(/^[a-f0-9]{32}$/);
    expect(next.hidden.find(([name]) => name === 'captcha_id')?.[1]).not.toBe(challenge);
    expect(next.hidden.filter(([name]) => name !== 'captcha_id')).toEqual(form.hidden.filter(([name]) => name !== 'captcha_id'));
    expect(next.controls).toEqual(form.controls); expect(next.rules).toEqual(form.rules);
    expect(new URL(next.captchaUrl, 'https://openorigin.link').searchParams.get('challenge')).toBe(next.hidden.find(([name]) => name === 'captcha_id')?.[1]);
  });

  it('注册结果匿名查询按真实登录表单处理，不补造缺失的 captcha_id', async () => {
    const form = getForm(queryHtml(), '/register?status=1');
    expect(form.kind).toBe('query'); expect(form.action).toBe('/actions/login');
    const refreshed = refreshRegistrationCaptcha(form);
    expect(refreshed.hidden.some(([name]) => name === 'captcha_id')).toBe(false);
    expect(new URL(refreshed.captchaUrl, 'https://openorigin.link').searchParams.has('challenge')).toBe(false);
    const request = vi.fn().mockResolvedValue(response(queryHtml(), 200, 'text/html')); vi.stubGlobal('fetch', request);
    expect((await loadRegistrationPage('/register?status=1')).kind).toBe('form');
    expect((request.mock.calls[0][1] as RequestInit).method || 'GET').toBe('GET');
  });

  it('新增可见字段、外站规则/动作或密码控件变化时转入明确兼容边界', () => {
    for (const html of [registerHtml({ extra: '<input name="new_required_step" required>' }), registerHtml().replace('href="/about#about-rules"', 'href="https://example.com/rules"'), registerHtml().replace('action="/actions/register"', 'action="https://example.com/register"'), registerHtml().replace('name="password" type="password"', 'name="password" type="text"')]) {
      expect(() => parseRegistrationPage(html)).toThrow(RegistrationError);
    }
    expect(() => parseRegistrationPage('<main>维护中</main>')).toThrow();
    expect(() => parseRegistrationPage(registerHtml(), 'https://example.com/register')).toThrow();
  });

  it('仅显式 ok/安全重定向表示已处理，异常结果不当作成功且遮蔽敏感回显', () => {
    expect(parseRegistrationResponse(200, { ok: true, redirect: '/setup' })).toEqual({ redirect: '/setup' });
    for (const redirect of ['https://example.com', '//example.com', '/actions/community', '/\\example.com']) expect(() => parseRegistrationResponse(200, { ok: true, redirect })).toThrow();
    try { parseRegistrationResponse(422, { ok: false, error: `拒绝 ${values.password} ${csrf}`, field: 'password' }, null, [values.password!, csrf]); }
    catch (error) { expect(error).toBeInstanceOf(RegistrationError); expect((error as Error).message).not.toContain(values.password); expect((error as Error).message).not.toContain(csrf); }
    expect(() => parseRegistrationResponse(200, { message: 'created' })).toThrow();
  });

  it('网络结果不明不重试 POST，并保留可识别 uncertain 状态', async () => {
    const request = vi.fn().mockRejectedValue(new TypeError('network')); vi.stubGlobal('fetch', request);
    await expect(submitRegistrationForm(getForm(), values, true)).rejects.toMatchObject({ code: 'uncertain' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('提交超时覆盖响应体读取，不能在收到 headers 后失去边界', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: () => new Promise<string>(() => {}) }); vi.stubGlobal('fetch', request);
    const outcome = submitRegistrationForm(getForm(), values, true).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(30001);
    expect(await outcome).toMatchObject({ code: 'uncertain' });
    expect(request).toHaveBeenCalledTimes(1); expect((request.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);
  });

  it('GitHub 使用注册原表单的 signup purpose，不误用 signin', async () => {
    const request = vi.fn().mockResolvedValue(response({ ok: true, authorize_url: 'https://github.com/login/oauth/authorize?client_id=fixture&state=fixture' })); vi.stubGlobal('fetch', request);
    expect((await startRegistrationGithub(getForm())).kind).toBe('authorize');
    const body = (request.mock.calls[0][1] as RequestInit).body as FormData;
    expect(body.get('purpose')).toBe('signup'); expect(body.get('return_path')).toBe('/register?status=1');
  });
});

describe('注册审批只读状态与前台轮询', () => {
  it('只接受真实六状态，保留原说明/链接但不复制未经确认的撤回动作', () => {
    const request = vi.fn(); vi.stubGlobal('fetch', request);
    for (const status of ['pending', 'approved', 'rejected', 'withdrawn', 'expired', 'signed_in']) {
      const view = parseRegistrationPage(`<section data-application-status="${status}"><h2>服务器状态标题</h2><p>服务器提供的说明。</p><form action="/actions/unknown-withdraw" method="post"><input name="unknown_field"></form><a href="/login">登录</a></section>`, '/register?status=1');
      expect(view).toMatchObject({ kind: 'status', status, title: '服务器状态标题', detail: ['服务器提供的说明。'], hasOriginalActions: true, links: [{ label: '登录', href: '/login' }] });
      expect(parseRegistrationPoll(200, { ok: true, status })).toEqual({ kind: 'state', status });
    }
    expect(() => parseRegistrationPoll(200, { ok: true, status: 'new_state' })).toThrow();
    expect(() => parseRegistrationPage('<section data-application-status="new_state"></section>')).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('401/403/404 终止轮询；其他失败遵循基线、指数退避和 Retry-After 上限', () => {
    for (const status of [401, 403, 404]) expect(parseRegistrationPoll(status, null)).toEqual({ kind: 'stop', statusCode: status });
    expect(registrationPollDelay(0)).toBe(15000); expect(registrationPollDelay(1)).toBe(30000); expect(registrationPollDelay(4)).toBe(240000); expect(registrationPollDelay(4, 900)).toBe(300000); expect(registrationPollDelay(1, 70)).toBe(70000);
  });

  it('隐藏时不发轮询，恢复前台才 GET，离开后不再安排请求', async () => {
    vi.useFakeTimers(); let visible = false;
    const request = vi.fn().mockResolvedValue(response({ ok: true, status: 'pending' })); vi.stubGlobal('fetch', request);
    const onState = vi.fn(); const stop = watchRegistrationStatus({ onState, isVisible: () => visible });
    await vi.advanceTimersByTimeAsync(60000); expect(request).not.toHaveBeenCalled();
    visible = true; document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(1); expect(onState).toHaveBeenLastCalledWith('pending');
    const [url, options] = request.mock.calls[0] as [string, RequestInit]; expect(url.endsWith('/register?status=poll')).toBe(true); expect(options.method || 'GET').toBe('GET'); expect(options.body).toBeUndefined();
    visible = false; document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(60000); expect(request).toHaveBeenCalledTimes(1);
    stop(); visible = true; document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(60000); expect(request).toHaveBeenCalledTimes(1);
  });

  it('同一时刻只有一个请求，终态到达后停止，不自动产生申请写操作', async () => {
    vi.useFakeTimers(); let release!: (value: Response) => void;
    const request = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; })).mockResolvedValue(response({ ok: true, status: 'approved' })); vi.stubGlobal('fetch', request);
    const onState = vi.fn(); const stop = watchRegistrationStatus({ onState, isVisible: () => true });
    await vi.advanceTimersByTimeAsync(0); window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(0); expect(request).toHaveBeenCalledTimes(1);
    release(response({ ok: true, status: 'pending' })); await vi.advanceTimersByTimeAsync(0); await vi.advanceTimersByTimeAsync(15000);
    expect(request).toHaveBeenCalledTimes(2); expect(onState).toHaveBeenLastCalledWith('approved');
    await vi.advanceTimersByTimeAsync(600000); expect(request).toHaveBeenCalledTimes(2); stop();
  });

  it('读取 poll 响应体也受 8 秒上限约束', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: () => new Promise<string>(() => {}) }));
    const outcome = pollRegistrationStatus().catch((error: unknown) => error); await vi.advanceTimersByTimeAsync(8001);
    expect(await outcome).toMatchObject({ code: 'request_failed' });
  });
});

describe('注册界面规则确认与未知结果防重复', () => {
  async function renderPanel() {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    uiContainer = document.createElement('div'); document.body.append(uiContainer); uiRoot = createRoot(uiContainer);
    const callbacks = { onBack: vi.fn(), onLogin: vi.fn(), onSuccess: vi.fn(), onOpen: vi.fn() };
    await act(async () => { uiRoot!.render(React.createElement(RegistrationPanel, callbacks)); });
    return callbacks;
  }
  async function edit(name: string, value: string) {
    const input = uiContainer!.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  }

  it('真实规则链接可查看，初始不勾选，刷新验证码不丢普通字段', async () => {
    const request = vi.fn().mockResolvedValue(response(registerHtml({ checked: true }), 200, 'text/html')); vi.stubGlobal('fetch', request);
    const callbacks = await renderPanel();
    const checkbox = uiContainer!.querySelector<HTMLInputElement>('input[name="accept_rules"]')!;
    expect(checkbox.checked).toBe(false);
    await edit('email', 'kept@example.test'); await edit('nickname', '保留昵称');
    const rule = Array.from(uiContainer!.querySelectorAll('button')).find((button) => button.textContent === '社区规则')!;
    await act(async () => rule.click()); expect(callbacks.onOpen).toHaveBeenCalledWith('/about#about-rules');
    const refresh = uiContainer!.querySelector<HTMLButtonElement>('button[aria-label="刷新验证码"]')!;
    await act(async () => refresh.click());
    expect(uiContainer!.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe('kept@example.test');
    expect(uiContainer!.querySelector<HTMLInputElement>('input[name="nickname"]')?.value).toBe('保留昵称');
    expect(uiContainer!.querySelector<HTMLInputElement>('input[name="accept_rules"]')?.checked).toBe(false);
    expect(request.mock.calls.every(([, options]) => (options as RequestInit).method !== 'POST')).toBe(true);
  });

  it('POST已处理但后续状态页失配时锁住再次注册，并清除密码保留普通资料', async () => {
    const request = vi.fn().mockImplementation((url: string, options: RequestInit) => Promise.resolve(options.method === 'POST' ? response({ ok: true, redirect: '/register?status=1' }) : url.includes('status=1') ? response('<main>新状态流程</main>', 200, 'text/html') : response(registerHtml(), 200, 'text/html'))); vi.stubGlobal('fetch', request);
    await renderPanel();
    await edit('email', 'kept@example.test'); await edit('nickname', '保留昵称'); await edit('password', values.password!); await edit('rpassword', values.rpassword!); await edit('verify', 'AB12');
    await act(async () => { uiContainer!.querySelector<HTMLInputElement>('input[name="accept_rules"]')!.click(); uiContainer!.querySelector('img')!.dispatchEvent(new Event('load')); });
    await act(async () => { uiContainer!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(request.mock.calls.filter(([, options]) => (options as RequestInit).method === 'POST')).toHaveLength(1);
    expect(uiContainer!.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    expect(uiContainer!.textContent).toContain('服务器已处理提交'); expect(uiContainer!.textContent).toContain('查询提交结果');
    expect(uiContainer!.querySelector<HTMLInputElement>('input[name="password"]')?.value).toBe('');
    expect(uiContainer!.querySelector<HTMLInputElement>('input[name="rpassword"]')?.value).toBe('');
    expect(uiContainer!.querySelector<HTMLInputElement>('input[name="email"]')?.value).toBe('kept@example.test');
  });
});
