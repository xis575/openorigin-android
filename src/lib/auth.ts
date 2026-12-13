import { loadHome, type HomeData } from './forum';
import { FORUM_ORIGIN, forumUrl } from './native';

export type AuthField = 'identifier' | 'password' | 'verify';
export type AuthErrorCode = 'invalid_page' | 'session_expired' | 'already_authenticated' | 'request_failed' | 'uncertain' | 'rate_limited';

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly field?: AuthField;
  readonly retryAfter?: number;
  constructor(message: string, options: { code?: AuthErrorCode; field?: AuthField; retryAfter?: number } = {}) {
    super(message);
    this.name = 'AuthError';
    this.code = options.code || 'request_failed';
    this.field = options.field;
    this.retryAfter = options.retryAfter;
  }
}

interface GithubForm { action: '/auth/github/start'; hidden: Readonly<Record<string, string>> }
export interface LoginSession {
  action: '/actions/login';
  hidden: Readonly<Record<string, string>>;
  captchaUrl: string;
  captchaRefreshPath: string;
  identifierLabel: string;
  identifierPlaceholder: string;
  github?: GithubForm;
  githubRecovery?: GithubForm;
}

export interface LoginCredentials { identifier: string; password: string; verify: string }
export type PasswordLoginResult =
  | { authenticated: true; home: HomeData; redirect: string }
  | { authenticated: false; completionPath: string };
export type GithubLoginResult = { kind: 'authorize'; url: string } | { kind: 'complete'; location: string };

const MAX_RESPONSE = 2_000_000;
const githubLocations = new Set(['/', '/github', '/login', '/setup', '/register?status=1', '/setup?welcome=1', '/setup#github-account', '/governance', '/appeal']);

/** Map only the transport URL in development; session/CSRF values never enter storage. */
export function authRequestPath(path: string): string {
  const url = new URL(forumUrl(path));
  return (import.meta.env.DEV ? '/forum' : '') + url.pathname + url.search;
}

function sameOriginPath(value: string | null, requiredPath?: string): string {
  if (!value || /[\r\n\0]/.test(value)) throw new AuthError('登录页地址不完整，请重新加载。', { code: 'invalid_page' });
  let url: URL;
  try { url = new URL(forumUrl(value)); }
  catch { throw new AuthError('登录页地址已变化，请重新加载。', { code: 'invalid_page' }); }
  if (requiredPath && url.pathname !== requiredPath) throw new AuthError('登录页结构已变化，请重新加载。', { code: 'invalid_page' });
  return url.pathname + url.search + url.hash;
}

function hiddenFields(form: HTMLFormElement): Record<string, string> {
  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="hidden"][name]')) {
    if (!input.name || input.name.length > 100 || input.value.length > 8192) continue;
    fields[input.name] = input.value;
  }
  return fields;
}

function hasCsrf(value: string | undefined): value is string {
  return Boolean(value && value.length >= 8 && value.length <= 4096 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]'));
}

export function parseLoginPage(html: string): LoginSession {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (/Just a moment/i.test(doc.title) || doc.querySelector('#challenge-running, #challenge-form')) {
    throw new AuthError('网站需要完成访问验证，请打开社区验证后再试。', { code: 'invalid_page' });
  }
  const form = doc.querySelector<HTMLFormElement>('form[data-auth-form][action="/actions/login"]');
  if (!form && doc.querySelector('details.o-account')) throw new AuthError('你已登录。', { code: 'already_authenticated' });
  if (!form || form.method.toLowerCase() !== 'post') throw new AuthError('暂时无法读取登录表单，请重新加载。', { code: 'invalid_page' });
  sameOriginPath(form.getAttribute('action'), '/actions/login');
  const hidden = hiddenFields(form);
  if (!hasCsrf(hidden._csrf)) hidden._csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  const captcha = form.querySelector<HTMLImageElement>('img[data-captcha-refresh]');
  if (!hasCsrf(hidden._csrf) || !/^[a-f\d]{32}$/i.test(hidden.captcha_id || '') || !captcha) {
    throw new AuthError('登录页校验信息已失效，请重新加载。', { code: 'invalid_page' });
  }
  const captchaPath = sameOriginPath(captcha.getAttribute('src'), '/captcha');
  const refreshPath = sameOriginPath(captcha.getAttribute('data-captcha-refresh'), '/captcha');
  // Never infer recovery support from the sign-in button. Each action needs
  // its own enabled provider form and must keep its original hidden fields.
  function provider(purpose: 'signin' | 'recover'): GithubForm | undefined {
    for (const candidate of doc.querySelectorAll<HTMLFormElement>('form[data-github-form]')) {
      if (candidate.method.toLowerCase() !== 'post' || candidate.closest('[hidden]') ||
          candidate.querySelector('button:disabled, input[type=submit]:disabled')) continue;
      const fields = hiddenFields(candidate);
      if (fields.purpose !== purpose) continue;
      try {
        sameOriginPath(candidate.getAttribute('action'), '/auth/github/start');
        if (!hasCsrf(fields._csrf)) {
          if (purpose === 'recover') continue;
          fields._csrf = hidden._csrf;
        }
        return { action: '/auth/github/start', hidden: fields };
      } catch { /* A changed optional provider must not disable password login. */ }
    }
  }
  const github = provider('signin');
  const githubRecovery = provider('recover');
  return {
    action: '/actions/login', hidden, captchaUrl: authRequestPath(captchaPath), captchaRefreshPath: refreshPath,
    identifierLabel: form.querySelector('[data-login-label]')?.textContent?.trim() || '邮箱 / UID',
    identifierPlaceholder: form.querySelector<HTMLInputElement>('input[name="identifier"]')?.placeholder || '邮箱或 UID',
    ...(github ? { github } : {}),
    ...(githubRecovery ? { githubRecovery } : {}),
  };
}

export function refreshLoginCaptcha(session: LoginSession): LoginSession {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const challenge = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const url = new URL(session.captchaRefreshPath, FORUM_ORIGIN);
  url.searchParams.set('challenge', challenge);
  url.searchParams.set('r', String(Date.now()));
  return { ...session, hidden: { ...session.hidden, captcha_id: challenge }, captchaUrl: authRequestPath(url.pathname + url.search) };
}

async function request(path: string, options: RequestInit, signal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, 30_000);
  try {
    return await fetch(authRequestPath(path), { ...options, signal: controller.signal, credentials: 'same-origin', mode: 'same-origin', redirect: options.method === 'POST' ? 'error' : 'follow', cache: 'no-store' });
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const uncertain = options.method === 'POST';
    throw new AuthError(uncertain ? '连接中断，提交结果暂无法确认。请先检查登录状态，再重试。' : '暂时连接不上论坛，请检查网络后重试。', { code: uncertain ? 'uncertain' : 'request_failed' });
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function loadLoginSession(signal?: AbortSignal): Promise<LoginSession> {
  const response = await request('/login', { headers: { Accept: 'text/html' } }, signal);
  if (!response.ok) throw responseError(response.status, null, response.headers.get('Retry-After'));
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new AuthError('登录页暂时不可用，请稍后重试。', { code: 'invalid_page' });
  const html = await response.text();
  if (html.length > MAX_RESPONSE) throw new AuthError('登录页返回异常，请稍后重试。', { code: 'invalid_page' });
  return parseLoginPage(html);
}

function record(data: unknown): Record<string, unknown> | null {
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? data as Record<string, unknown> : null;
}

function responseError(status: number, data: unknown, retryAfter: string | null = null, secrets: string[] = []): AuthError {
  const messages: Record<number, string> = { 400: '请核对填写内容后重试。', 401: '登录未完成，请检查账号和密码。', 403: '页面校验已失效，请刷新验证码后重试。', 413: '提交内容过大，请检查填写内容。', 429: '操作过于频繁，请稍后重试。', 503: '服务暂时不可用，请稍后重试。' };
  let message = messages[status] || '提交结果暂无法确认，请检查登录状态后再试。';
  const value = record(data);
  if ([400, 403, 409, 422, 429].includes(status) && value?.ok === false && typeof value.error === 'string' && value.error.length <= 500) {
    message = value.error.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() || message;
  }
  for (const secret of secrets) if (secret) message = message.split(secret).join('••••');
  const retry = Number.parseInt(retryAfter || '', 10);
  const seconds = status === 429 && Number.isFinite(retry) && retry > 0 && retry <= 3600 ? retry : undefined;
  if (seconds) message += ` 请在 ${seconds} 秒后重试。`;
  const field = value && typeof value.field === 'string' && ['identifier', 'password', 'verify'].includes(value.field) ? value.field as AuthField : undefined;
  return new AuthError(message, { code: status === 403 ? 'session_expired' : status === 429 ? 'rate_limited' : status >= 500 || status === 0 ? 'uncertain' : 'request_failed', field, retryAfter: seconds });
}

export function parseLoginResponse(status: number, payload: unknown, retryAfter: string | null = null, secrets: string[] = []): { redirect: string } {
  const data = record(payload);
  if (status >= 200 && status < 300 && data?.ok === true && typeof data.redirect === 'string' && /^\/(?!\/)[^\r\n]*$/.test(data.redirect)) {
    return { redirect: sameOriginPath(data.redirect) };
  }
  throw responseError(status, payload, retryAfter, secrets);
}

export function parseGithubResponse(status: number, payload: unknown, retryAfter: string | null = null, secrets: string[] = []): GithubLoginResult {
  const data = record(payload);
  if (status < 200 || status >= 300 || data?.ok !== true) throw responseError(status, payload, retryAfter, secrets);
  if (typeof data.authorize_url === 'string') {
    try {
      const url = new URL(data.authorize_url);
      if (url.origin === 'https://github.com' && url.pathname === '/login/oauth/authorize' && !url.username && !url.password && !url.hash) return { kind: 'authorize', url: url.href };
    } catch { /* Return only the safe provider-specific error below. */ }
    throw new AuthError('GitHub 授权地址已变化，请重新加载登录页。', { code: 'invalid_page' });
  }
  if (typeof data.location === 'string' && githubLocations.has(data.location)) return { kind: 'complete', location: data.location };
  throw new AuthError('GitHub 登录结果暂无法确认，请检查登录状态。', { code: 'uncertain' });
}

async function responsePayload(response: Response): Promise<unknown> {
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return null;
  try {
    const body = await response.text();
    return body.length <= MAX_RESPONSE ? JSON.parse(body) as unknown : null;
  } catch { return null; }
}

export async function submitPasswordLogin(session: LoginSession, credentials: LoginCredentials, signal?: AbortSignal): Promise<PasswordLoginResult> {
  if (!credentials.identifier.trim() || !credentials.password || !credentials.verify.trim()) throw new AuthError('请填写账号、密码和验证码。');
  const body = new FormData();
  for (const [key, value] of Object.entries(session.hidden)) body.set(key, value);
  body.set('identifier', credentials.identifier.trim());
  body.set('password', credentials.password);
  body.set('verify', credentials.verify.trim());
  const response = await request(session.action, { method: 'POST', body, headers: { Accept: 'application/json' } }, signal);
  const parsed = parseLoginResponse(response.status, await responsePayload(response), response.headers.get('Retry-After'), [credentials.password, session.hidden._csrf, session.hidden.captcha_id]);
  const home = await loadHome(signal);
  if (home.user) return { authenticated: true, home, redirect: parsed.redirect };
  if (['/setup', '/github', '/appeal', '/governance'].includes(new URL(parsed.redirect, FORUM_ORIGIN).pathname)) return { authenticated: false, completionPath: parsed.redirect };
  throw new AuthError('服务器已处理登录，但账号状态暂无法确认。请刷新登录状态后核对。', { code: 'uncertain' });
}

export async function startGithubLogin(session: LoginSession, signal?: AbortSignal, purpose: 'signin' | 'recover' = 'signin'): Promise<GithubLoginResult> {
  const form = purpose === 'recover' ? session.githubRecovery : session.github;
  if (!form || form.hidden.purpose !== purpose) throw new AuthError('当前登录页没有提供此 GitHub 操作，请重新加载。', { code: 'invalid_page' });
  const body = new FormData();
  for (const [key, value] of Object.entries(form.hidden)) body.set(key, value);
  const response = await request(form.action, { method: 'POST', body, headers: { Accept: 'application/json' } }, signal);
  return parseGithubResponse(response.status, await responsePayload(response), response.headers.get('Retry-After'), Object.values(form.hidden).filter(value => value.length > 8));
}
