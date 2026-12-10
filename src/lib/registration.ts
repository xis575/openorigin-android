import { AuthError, authRequestPath, parseGithubResponse, type GithubLoginResult } from './auth';
import { FORUM_ORIGIN, forumUrl } from './native';

export type RegistrationField = 'email' | 'nickname' | 'invitation' | 'password' | 'rpassword' | 'application' | 'accept_rules' | 'verify' | 'identifier';
export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'expired' | 'signed_in';
export type RegistrationErrorCode = 'unsupported' | 'invalid_page' | 'invalid_field' | 'request_failed' | 'session_expired' | 'rate_limited' | 'uncertain';
export class RegistrationError extends Error {
  readonly code: RegistrationErrorCode;
  readonly field?: RegistrationField;
  readonly retryAfter?: number;
  constructor(message: string, options: { code?: RegistrationErrorCode; field?: RegistrationField; retryAfter?: number } = {}) {
    super(message); this.name = 'RegistrationError'; this.code = options.code || 'request_failed'; this.field = options.field; this.retryAfter = options.retryAfter;
  }
}
export interface RegistrationLink { label: string; href: string }
export interface RegistrationControl {
  name: RegistrationField; label: string; type: 'text' | 'email' | 'password' | 'textarea' | 'checkbox';
  required: boolean; maxLength?: number; placeholder?: string; autoComplete?: string; initialValue: string;
  help?: string; minimumMeaningful?: number; passwordBytes?: { min: number; max: number }; checkboxValue?: string;
}
type HiddenFields = ReadonlyArray<readonly [string, string]>;
export interface RegistrationForm {
  kind: 'registration' | 'query'; sourcePath: string; action: '/actions/register' | '/actions/login';
  hidden: HiddenFields; controls: RegistrationControl[]; submitLabel: string; rules: RegistrationLink[];
  captchaUrl: string; captchaRefreshPath: '/captcha';
  github?: { action: '/auth/github/start'; hidden: HiddenFields }; githubFallback: boolean;
}
export interface RegistrationStatus {
  kind: 'status'; sourcePath: string; status: ApplicationStatus; title: string; detail: string[];
  links: RegistrationLink[]; hasOriginalActions: boolean;
}
export type RegistrationView = { kind: 'form'; sourcePath: string; form: RegistrationForm } | RegistrationStatus;
export type RegistrationValues = Partial<Record<RegistrationField, string>>;
const fieldNames = new Set<RegistrationField>(['email', 'nickname', 'invitation', 'password', 'rpassword', 'application', 'accept_rules', 'verify', 'identifier']);
const states = new Set<ApplicationStatus>(['pending', 'approved', 'rejected', 'withdrawn', 'expired', 'signed_in']);
const MAX_RESPONSE = 2_000_000;
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const validToken = (value?: string) => Boolean(value && value.length >= 8 && value.length <= 8192 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]'));

function pathOf(value: string | null, required?: string): string {
  try {
    if (!value || /[\r\n\0]/.test(value)) throw new Error();
    const url = new URL(forumUrl(value));
    if (required && url.pathname !== required) throw new Error();
    return url.pathname + url.search + url.hash;
  } catch { throw new RegistrationError('注册流程地址已变化，请在应用内完整页面继续。', { code: 'unsupported' }); }
}

function readHidden(form: HTMLFormElement, doc: Document): Array<[string, string]> {
  const values: Array<[string, string]> = [];
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="hidden"][name]')) {
    if (input.disabled) continue;
    if (!input.name || input.name.length > 100 || input.value.length > 8192 || values.length >= 128) throw new RegistrationError('注册表单结构已变化，请在完整页面继续。', { code: 'unsupported' });
    values.push([input.name, input.value]);
  }
  if (!values.some(([name]) => name === '_csrf')) values.push(['_csrf', doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '']);
  if (!validToken(values.find(([name]) => name === '_csrf')?.[1])) throw new RegistrationError('页面校验信息已失效，请重新加载。', { code: 'invalid_page' });
  return values;
}

function readLinks(container: ParentNode): RegistrationLink[] {
  return Array.from(container.querySelectorAll('a[href]')).flatMap((anchor) => {
    try {
      const href = pathOf(anchor.getAttribute('href'));
      if (new URL(href, FORUM_ORIGIN).pathname.startsWith('/actions/')) return [];
      const label = text(anchor);
      return label ? [{ label, href }] : [];
    } catch { return []; }
  }).filter((link, index, all) => all.findIndex((item) => item.href === link.href && item.label === link.label) === index);
}

export function parseRegistrationPage(html: string, requestedPath = '/register'): RegistrationView {
  const sourcePath = pathOf(requestedPath, '/register');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (/Just a moment/i.test(doc.title) || doc.querySelector('#challenge-running, #challenge-form')) throw new RegistrationError('网站需要完成访问验证，请在应用内完整页面继续。', { code: 'unsupported' });
  const card = doc.querySelector('[data-application-status]');
  if (card) {
    const status = card.getAttribute('data-application-status') as ApplicationStatus;
    if (!states.has(status)) throw new RegistrationError('申请状态协议已变化，请在完整页面查看。', { code: 'unsupported' });
    const defaults: Record<ApplicationStatus, string> = { pending: '申请审核中', approved: '申请已通过', rejected: '申请未通过', withdrawn: '申请已撤回', expired: '申请已过期', signed_in: '账号已登录' };
    return { kind: 'status', sourcePath, status, title: text(card.querySelector('h1, h2')) || defaults[status], detail: Array.from(card.querySelectorAll('p')).filter((node) => !node.closest('form,[hidden]')).map(text).filter(Boolean), links: readLinks(card), hasOriginalActions: Boolean(card.querySelector('form')) };
  }
  const form = doc.querySelector<HTMLFormElement>('form[data-auth-form][action="/actions/register"], form.o-application-query[data-auth-form][action="/actions/login"]');
  if (!form || form.method.toLowerCase() !== 'post') throw new RegistrationError('当前页面不是已兼容的注册或查询表单，请在完整页面继续。', { code: 'unsupported' });
  const kind = form.getAttribute('action') === '/actions/register' ? 'registration' : 'query';
  const action = kind === 'registration' ? '/actions/register' : '/actions/login';
  pathOf(form.getAttribute('action'), action);
  const hidden = readHidden(form, doc);
  if (hidden.some(([name]) => fieldNames.has(name as RegistrationField))) throw new RegistrationError('注册表单字段已变化，请在完整页面继续。', { code: 'unsupported' });
  const names = new Set<RegistrationField>();
  const controls: RegistrationControl[] = [];
  for (const element of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select')) {
    if (element.disabled || !element.name) continue;
    const name = element.name as RegistrationField;
    if (!fieldNames.has(name) || names.has(name) || element.tagName === 'SELECT') throw new RegistrationError('注册流程新增了字段，请在完整页面继续填写。', { code: 'unsupported' });
    const input = element as HTMLInputElement;
    const type = element.tagName === 'TEXTAREA' ? 'textarea' : input.type;
    if (!['text', 'email', 'password', 'checkbox'].includes(type) && type !== 'textarea') throw new RegistrationError('注册控件类型已变化，请在完整页面继续。', { code: 'unsupported' });
    if (type === 'checkbox' && name !== 'accept_rules') throw new RegistrationError('注册确认项已变化，请在完整页面继续。', { code: 'unsupported' });
    if ((name === 'password' || name === 'rpassword') && type !== 'password') throw new RegistrationError('密码输入流程已变化，请在完整页面继续。', { code: 'unsupported' });
    names.add(name);
    const label = element.id ? Array.from(form.querySelectorAll('label')).find((item) => item.htmlFor === element.id) : null;
    const wrapLabel = element.closest('label');
    const labelCopy = (label || wrapLabel)?.cloneNode(true) as Element | undefined;
    labelCopy?.querySelectorAll('input,textarea,select,a').forEach((node) => node.remove());
    const described = (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => doc.getElementById(id)).filter((node) => node && !node.matches('#auth-error'));
    const maxLength = Number.parseInt(element.getAttribute('maxlength') || '', 10);
    const placeholder = element.getAttribute('placeholder') || undefined;
    const byteRange = name === 'password' && kind === 'registration' ? placeholder?.match(/(\d+)\s*[–—-]\s*(\d+)\s*字节/) : null;
    controls.push({ name, label: text(labelCopy) || name, type: type as RegistrationControl['type'], required: element.required, maxLength: Number.isInteger(maxLength) && maxLength > 0 ? maxLength : undefined, placeholder, autoComplete: element.getAttribute('autocomplete') || undefined, initialValue: type === 'password' || type === 'checkbox' || name === 'verify' ? '' : element.value, help: described.map(text).filter(Boolean).join(' ') || undefined, minimumMeaningful: name === 'application' && element.hasAttribute('data-application-text') ? element.getAttribute('data-application-min') === '0' ? 0 : 50 : undefined, passwordBytes: byteRange ? { min: Number(byteRange[1]), max: Number(byteRange[2]) } : undefined, checkboxValue: type === 'checkbox' ? input.value : undefined });
  }
  const requiredNames: RegistrationField[] = kind === 'registration' ? ['email', 'nickname', 'password', 'rpassword', 'application', 'accept_rules', 'verify'] : ['identifier', 'password', 'verify'];
  if (requiredNames.some((name) => !names.has(name))) throw new RegistrationError('注册表单缺少必要字段，请在完整页面继续。', { code: 'unsupported' });
  if (kind === 'registration' && ['operation_id', 'registration_mode', 'registration_version', 'captcha_id'].some((key) => !hidden.find(([name]) => name === key)?.[1])) throw new RegistrationError('注册校验信息不完整，请重新加载。', { code: 'invalid_page' });
  const captcha = form.querySelector<HTMLImageElement>('img[data-captcha-refresh]');
  if (!captcha) throw new RegistrationError('当前验证码流程尚未兼容，请在完整页面继续。', { code: 'unsupported' });
  const captchaPath = pathOf(captcha.getAttribute('src'), '/captcha');
  pathOf(captcha.getAttribute('data-captcha-refresh'), '/captcha');
  const challenge = hidden.filter(([name]) => name === 'captcha_id');
  if (challenge.length > 1 || (challenge.length === 1 && !/^[a-f\d]{32}$/i.test(challenge[0][1]))) throw new RegistrationError('验证码校验已失效，请重新加载。', { code: 'invalid_page' });
  const rulesLabel = form.querySelector('input[name="accept_rules"]')?.closest('label');
  const rules = rulesLabel ? readLinks(rulesLabel) : [];
  if (kind === 'registration' && !rules.length) throw new RegistrationError('社区规则入口已变化，请在完整页面确认。', { code: 'unsupported' });
  let github: RegistrationForm['github'];
  const provider = doc.querySelector<HTMLFormElement>('form[data-github-form]');
  if (provider && provider.method.toLowerCase() === 'post' && !provider.querySelector('input:not([type="hidden"]):not([type="submit"]),textarea,select')) {
    try {
      pathOf(provider.getAttribute('action'), '/auth/github/start');
      const fields = readHidden(provider, doc);
      if (fields.find(([name]) => name === 'purpose')?.[1]) github = { action: '/auth/github/start', hidden: fields };
    } catch { /* The original provider form remains available through the complete page. */ }
  }
  return { kind: 'form', sourcePath, form: { kind, sourcePath, action, hidden, controls, submitLabel: text(form.querySelector('button[type="submit"]')) || (kind === 'registration' ? '注册' : '查询 / 登录'), rules, captchaUrl: authRequestPath(captchaPath), captchaRefreshPath: '/captcha', github, githubFallback: Boolean(provider && !github) } };
}

export function registrationMeaningfulLength(value: string): number { return (value.match(/[\p{L}\p{N}]/gu) || []).length; }

export function refreshRegistrationCaptcha(form: RegistrationForm): RegistrationForm {
  let hidden = form.hidden.map(([name, value]) => [name, value] as [string, string]);
  const url = new URL(form.captchaRefreshPath, FORUM_ORIGIN);
  if (hidden.some(([name]) => name === 'captcha_id')) {
    const random = crypto.getRandomValues(new Uint8Array(16));
    const challenge = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
    hidden = hidden.map(([name, value]) => [name, name === 'captcha_id' ? challenge : value]);
    url.searchParams.set('challenge', challenge);
  }
  url.searchParams.set('r', String(Date.now()));
  return { ...form, hidden, captchaUrl: authRequestPath(url.pathname + url.search) };
}

export function buildRegistrationData(form: RegistrationForm, values: RegistrationValues, acceptedRules: boolean): FormData {
  for (const control of form.controls) {
    const value = values[control.name] || '';
    if (control.type === 'checkbox') {
      if (control.required && !acceptedRules) throw new RegistrationError('请阅读并主动同意社区规则。', { code: 'invalid_field', field: control.name });
      continue;
    }
    if (control.required && (control.type === 'password' ? !value : !value.trim())) throw new RegistrationError(`请填写${control.label}。`, { code: 'invalid_field', field: control.name });
    if (control.maxLength && value.length > control.maxLength) throw new RegistrationError(`${control.label}超出了允许长度。`, { code: 'invalid_field', field: control.name });
    if (control.minimumMeaningful && registrationMeaningfulLength(value) < control.minimumMeaningful) throw new RegistrationError(`申请需满 ${control.minimumMeaningful} 字，空白和标点不计入。`, { code: 'invalid_field', field: control.name });
    if (control.passwordBytes) { const bytes = new TextEncoder().encode(value).byteLength; if (bytes < control.passwordBytes.min || bytes > control.passwordBytes.max) throw new RegistrationError(`密码需为 ${control.passwordBytes.min}–${control.passwordBytes.max} 字节。`, { code: 'invalid_field', field: control.name }); }
  }
  if (form.kind === 'registration' && values.password !== values.rpassword) throw new RegistrationError('两次填写的密码不一致。', { code: 'invalid_field', field: 'rpassword' });
  const body = new FormData();
  for (const [name, value] of form.hidden) body.append(name, value);
  for (const control of form.controls) {
    if (control.type === 'checkbox') { if (acceptedRules) body.append(control.name, control.checkboxValue || '1'); }
    else body.append(control.name, values[control.name] || '');
  }
  return body;
}

interface RegistrationResponse { status: number; ok: boolean; headers: Headers; body: string }
async function request(path: string, options: RequestInit = {}, signal?: AbortSignal, timeout = 30000): Promise<RegistrationResponse> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, timeout);
  try {
    const response = await fetch(authRequestPath(path), { ...options, signal: controller.signal, credentials: 'same-origin', mode: 'same-origin', redirect: options.method === 'POST' || path.includes('status=poll') ? 'error' : 'follow', cache: 'no-store' });
    let body = '';
    if (!(path.includes('status=poll') && [401, 403, 404].includes(response.status))) {
      body = await new Promise<string>((resolve, reject) => {
        const aborted = () => reject(new DOMException('Aborted', 'AbortError'));
        if (controller.signal.aborted) { aborted(); return; }
        controller.signal.addEventListener('abort', aborted, { once: true });
        response.text().then(resolve, reject).finally(() => controller.signal.removeEventListener('abort', aborted));
      });
      if (body.length > MAX_RESPONSE) throw new RegistrationError(options.method === 'POST' ? '提交结果超出可识别范围，请先查询注册状态，避免重复提交。' : '注册页面内容异常，请在完整页面继续。', { code: options.method === 'POST' ? 'uncertain' : 'unsupported' });
    }
    return { status: response.status, ok: response.ok, headers: response.headers, body };
  }
  catch (error) { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); if (error instanceof RegistrationError) throw error; throw new RegistrationError(options.method === 'POST' ? '连接中断，提交结果暂无法确认。请先查询注册结果，避免重复提交。' : '暂时连接不上论坛，请稍后重试。', { code: options.method === 'POST' ? 'uncertain' : 'request_failed' }); }
  finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

export async function loadRegistrationPage(path = '/register', signal?: AbortSignal): Promise<RegistrationView> {
  const sourcePath = pathOf(path, '/register');
  const response = await request(sourcePath, { headers: { Accept: 'text/html' } }, signal);
  if (!response.ok) throw new RegistrationError(`注册页面暂时不可用（${response.status}），请稍后重试。`);
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new RegistrationError('注册页面返回格式已变化，请在完整页面继续。', { code: 'unsupported' });
  const html = response.body;
  if (html.length > MAX_RESPONSE) throw new RegistrationError('注册页面内容异常，请在完整页面继续。', { code: 'unsupported' });
  return parseRegistrationPage(html, sourcePath);
}

function record(value: unknown): Record<string, unknown> | null { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null; }
function payloadOf(response: RegistrationResponse): unknown {
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) return null;
  try { return JSON.parse(response.body) as unknown; } catch { return null; }
}

export function parseRegistrationResponse(status: number, payload: unknown, retryAfter: string | null = null, secrets: string[] = []): { redirect: string } {
  const data = record(payload);
  if (status >= 200 && status < 300 && data?.ok === true && typeof data.redirect === 'string' && /^\/(?!\/)[^\r\n\0]*$/.test(data.redirect)) {
    try { const redirect = pathOf(data.redirect); if (new URL(redirect, FORUM_ORIGIN).pathname.startsWith('/actions/')) throw new Error(); return { redirect }; } catch { /* A processed write with an unknown redirect must not be retried automatically. */ }
  }
  const knownFailure = [400, 403, 409, 413, 422, 429].includes(status);
  const defaults: Record<number, string> = { 400: '请核对填写内容。', 403: '页面校验已失效，请重新加载后核对。', 409: '注册状态已变化，请先查询结果。', 413: '填写内容过长，请检查后重试。', 422: '请检查填写内容。', 429: '操作过于频繁，请稍后重试。' };
  let message = defaults[status] || '提交结果暂无法确认，请先查询注册结果，避免重复提交。';
  if (knownFailure && data?.ok === false && typeof data.error === 'string' && data.error.length <= 500) message = data.error.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim() || message;
  for (const secret of secrets) if (secret) message = message.split(secret).join('••••');
  const retry = Number.parseInt(retryAfter || '', 10);
  const seconds = status === 429 && retry > 0 && retry <= 3600 ? retry : undefined;
  const field = typeof data?.field === 'string' && fieldNames.has(data.field as RegistrationField) ? data.field as RegistrationField : undefined;
  throw new RegistrationError(message, { code: !knownFailure ? 'uncertain' : status === 403 ? 'session_expired' : status === 429 ? 'rate_limited' : 'request_failed', retryAfter: seconds, field });
}

export async function submitRegistrationForm(form: RegistrationForm, values: RegistrationValues, acceptedRules: boolean, signal?: AbortSignal): Promise<{ redirect: string }> {
  const body = buildRegistrationData(form, values, acceptedRules);
  const response = await request(form.action, { method: 'POST', body, headers: { Accept: 'application/json' } }, signal);
  return parseRegistrationResponse(response.status, await payloadOf(response), response.headers.get('Retry-After'), [values.password || '', values.rpassword || '', ...form.hidden.map(([, value]) => value).filter((value) => value.length >= 8)]);
}

export async function startRegistrationGithub(form: RegistrationForm, signal?: AbortSignal): Promise<GithubLoginResult> {
  if (!form.github) throw new RegistrationError('GitHub 注册流程需在应用内完整页面继续。', { code: 'unsupported' });
  const body = new FormData();
  for (const [name, value] of form.github.hidden) body.append(name, value);
  const response = await request(form.github.action, { method: 'POST', body, headers: { Accept: 'application/json' } }, signal);
  try { return parseGithubResponse(response.status, payloadOf(response), response.headers.get('Retry-After'), form.github.hidden.map(([, value]) => value).filter((value) => value.length >= 8)); }
  catch (error) {
    if (error instanceof AuthError) throw new RegistrationError(error.message, { code: error.code === 'uncertain' ? 'uncertain' : error.code === 'rate_limited' ? 'rate_limited' : error.code === 'invalid_page' ? 'unsupported' : 'request_failed', retryAfter: error.retryAfter });
    throw error;
  }
}

export type RegistrationPoll = { kind: 'state'; status: ApplicationStatus } | { kind: 'stop'; statusCode: number };
export function parseRegistrationPoll(status: number, payload: unknown, retryAfter: string | null = null): RegistrationPoll {
  if ([401, 403, 404].includes(status)) return { kind: 'stop', statusCode: status };
  const data = record(payload);
  if (status >= 200 && status < 300 && data?.ok === true && typeof data.status === 'string' && states.has(data.status as ApplicationStatus)) return { kind: 'state', status: data.status as ApplicationStatus };
  const retry = Number.parseInt(retryAfter || '', 10);
  throw new RegistrationError(status >= 200 && status < 300 ? '申请状态格式已变化，请在完整页面核对。' : '申请状态暂时无法查询，稍后会重试。', { code: status >= 200 && status < 300 ? 'unsupported' : 'request_failed', retryAfter: status === 429 && retry > 0 ? Math.min(retry, 300) : undefined });
}
export async function pollRegistrationStatus(signal?: AbortSignal): Promise<RegistrationPoll> {
  const response = await request('/register?status=poll', { headers: { Accept: 'application/json' } }, signal, 8000);
  return parseRegistrationPoll(response.status, await payloadOf(response), response.headers.get('Retry-After'));
}
export function registrationPollDelay(failures: number, retryAfter?: number): number { return Math.max(15000, Math.min(300000, retryAfter ? retryAfter * 1000 : 0), Math.min(300000, 15000 * 2 ** Math.min(Math.max(failures, 0), 4))); }

export function watchRegistrationStatus(options: { onState: (status: ApplicationStatus) => void; onError?: (error: RegistrationError) => void; onStopped?: () => void; isVisible?: () => boolean }): () => void {
  let timer: number | undefined, controller: AbortController | null = null, stopped = false, leaving = false, failures = 0;
  const visible = options.isVisible || (() => !document.hidden && document.hasFocus());
  const clear = () => { window.clearTimeout(timer); timer = undefined; };
  const schedule = (delay: number) => { clear(); if (!stopped && !leaving && visible()) timer = window.setTimeout(() => { void poll(); }, delay); };
  async function poll() {
    clear(); if (stopped || leaving || !visible() || controller) return;
    const current = new AbortController(); controller = current; let delay = 15000;
    try {
      const result = await pollRegistrationStatus(current.signal);
      if (current.signal.aborted || stopped || leaving || !visible()) return;
      if (result.kind === 'stop') { stopped = true; options.onStopped?.(); return; }
      failures = 0; options.onState(result.status);
      if (result.status !== 'pending') stopped = true;
    } catch (failure) {
      if (!current.signal.aborted && !stopped && !leaving && visible()) {
        const error = failure instanceof RegistrationError ? failure : new RegistrationError('申请状态暂时无法查询。');
        if (error.code === 'unsupported') stopped = true;
        failures = Math.min(failures + 1, 4); delay = registrationPollDelay(failures, error.retryAfter); options.onError?.(error);
      }
    } finally { if (controller === current) controller = null; schedule(delay); }
  }
  const resume = () => { clear(); if (leaving || !visible()) { controller?.abort(); return; } schedule(0); };
  const hide = () => { leaving = true; clear(); controller?.abort(); };
  const show = (event: PageTransitionEvent) => { leaving = false; if (event.persisted) stopped = false; resume(); };
  document.addEventListener('visibilitychange', resume); window.addEventListener('focus', resume); window.addEventListener('blur', resume); window.addEventListener('pagehide', hide); window.addEventListener('pageshow', show); resume();
  return () => { stopped = true; clear(); controller?.abort(); document.removeEventListener('visibilitychange', resume); window.removeEventListener('focus', resume); window.removeEventListener('blur', resume); window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', show); };
}
