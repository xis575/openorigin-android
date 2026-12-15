import { FORUM_ORIGIN, forumUrl } from './native';

export interface ThreadMessage { id: string; body: string; mine: boolean; unread: boolean; time?: string; author?: string; avatar?: string }
export interface MessageThreadData {
  status: 'ready' | 'guest' | 'unsupported'; sourcePath: string; title: string;
  messages: ThreadMessage[]; emptyText?: string; historyUnavailable: boolean;
  historyLinks: Array<{ label: string; path: string }>;
  recipient: { mode: 'fixed' | 'uid' | 'unavailable'; name?: string; uid: string; uidEditable: boolean; profilePath?: string };
  send: { enabled: boolean; maxLength: number; reason?: string };
  read: { enabled: boolean; reason?: string };
}
export interface RecipientConfirmation { uid: string; nickname: string; registeredAt: number; generation: number }
export class MessageThreadError extends Error {
  readonly code: 'login_required' | 'unsupported' | 'invalid_input' | 'busy' | 'expired' | 'rate_limited' | 'uncertain' | 'network';
  readonly requiresReload: boolean;
  readonly retryAfter?: number;
  constructor(message: string, code: MessageThreadError['code'] = 'unsupported', requiresReload = false, retryAfter?: number) {
    super(message); this.name = 'MessageThreadError'; this.code = code; this.requiresReload = requiresReload; this.retryAfter = retryAfter;
  }
}
interface Field { name: string; value: string }
interface RequestState { csrf: string; busy: boolean; stale: boolean; retryAt: number }
interface Secret extends RequestState {
  sendFields?: Field[]; bodyName?: string; fixedIdentity?: string; sent: boolean;
  // A read receipt is idempotent and must never acquire or release the send lock.
  receipt?: RequestState & { fields: Field[]; confirmed: Set<string> };
}
const contexts = new WeakMap<MessageThreadData, Secret>();
const confirmations = new WeakMap<RecipientConfirmation, { secret: Secret; identity: string; uid: string }>();
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const identityValid = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\s\u0000-\u001f]/u.test(value);
const uidValue = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : typeof value === 'string' && /^[0-9]{1,20}$/.test(value) && !/^0+$/.test(value) ? value.replace(/^0+/, '') : undefined;
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const csrfValid = (value: string | undefined): value is string => Boolean(value && value.length >= 8 && value.length <= 4096 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]'));

export function messageThreadPath(path: string): string {
  const url = new URL(forumUrl(path));
  if (url.pathname !== '/notice' || url.searchParams.get('view') !== 'letters' || url.searchParams.getAll('view').length !== 1) throw new MessageThreadError('私信会话链接无法识别，请在完整消息中心打开。');
  return url.pathname + url.search + url.hash;
}
function localPath(path: string, base: string): string | undefined {
  try { const url = new URL(forumUrl(new URL(path, new URL(base, FORUM_ORIGIN)).href)); return url.pathname + url.search + url.hash; } catch { return undefined; }
}
function requestPath(path: string): string { const url = new URL(path, FORUM_ORIGIN); return (import.meta.env.DEV ? '/forum' : '') + url.pathname + url.search; }
function fields(form: HTMLFormElement): Field[] {
  const result: Field[] = [];
  for (const input of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input[name],select[name],textarea[name]')) {
    if (input.matches(':disabled')) continue;
    if (input instanceof HTMLInputElement && (['file', 'submit', 'button', 'reset', 'image'].includes(input.type) || (['checkbox', 'radio'].includes(input.type) && !input.checked))) continue;
    if (input instanceof HTMLSelectElement) for (const option of input.selectedOptions) { if (!option.disabled) result.push({ name: input.name, value: option.value }); }
    else result.push({ name: input.name, value: input.value });
  }
  return result;
}
const value = (list: Field[], name: string) => list.find((field) => field.name === name)?.value;
function set(list: Field[], name: string, data: string) { for (let i = list.length - 1; i >= 0; i--) if (list[i].name === name) list.splice(i, 1); list.push({ name, value: data }); }
function validForm(form: HTMLFormElement): boolean {
  try { const action = form.getAttribute('action'); return !action || new URL(forumUrl(action)).pathname === '/actions/community'; } catch { return false; }
}
function safeAvatar(src: string | null, path: string): string | undefined {
  if (!src) return undefined;
  try { const url = new URL(src, new URL(path, FORUM_ORIGIN)); return url.protocol === 'https:' && !url.username && !url.password && ['openorigin.link', 'media.openorigin.link'].includes(url.hostname) ? url.href : undefined; } catch { return undefined; }
}

export function parseMessageThread(html: string, path: string): MessageThreadData {
  const sourcePath = messageThreadPath(path);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const result: MessageThreadData = { status: 'unsupported', sourcePath, title: '私信会话', messages: [], historyUnavailable: true, historyLinks: [], recipient: { mode: 'unavailable', uid: '', uidEditable: false }, send: { enabled: false, maxLength: 2000, reason: '当前页面未提供可核验的私信表单。' }, read: { enabled: false, reason: '请在完整会话中处理已读状态。' } };
  if (doc.body.dataset.page === 'login' || doc.querySelector('form[action="/actions/login"]')) return { ...result, status: 'guest' };
  const csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  const secret: Secret = { csrf, busy: false, stale: false, sent: false, retryAt: 0 };
  contexts.set(result, secret);
  const compose = doc.querySelector<HTMLFormElement>('form[data-dm-compose][data-v2-form]');
  const area = compose?.querySelector<HTMLTextAreaElement>('textarea[name]');
  const history = doc.querySelector('[data-dm-history]');
  const heading = doc.querySelector('.o-dm-heading');
  const profile = heading?.querySelector<HTMLAnchorElement>('a[href*="/user?"]');
  const profilePath = profile ? localPath(profile.getAttribute('href') || '', sourcePath) : undefined;
  const profileUrl = profilePath ? new URL(profilePath, FORUM_ORIGIN) : undefined;
  const headingIdentity = profileUrl?.pathname === '/user' ? profileUrl.searchParams.get('identity') : undefined;
  const headingName = text(profile);
  const initial = compose ? fields(compose) : [];
  const fixedIdentity = value(initial, 'to_identity');
  const uidInput = compose?.querySelector<HTMLInputElement>('input[name="to"]');
  const headingUidText = text(heading?.querySelector('.o-dm-peer-uid'));
  const headingUid = uidValue(headingUidText.match(/\bUID\s*[:：#]?\s*(\d{1,20})\b/i)?.[1] || headingUidText);
  const uid = uidValue(uidInput?.value) || headingUid || '';
  const uidEditable = Boolean(uidInput && !uidInput.matches(':disabled') && !uidInput.readOnly && uidInput.type !== 'hidden');
  result.title = headingName ? `与${headingName}的私信` : '私信会话';
  result.recipient = { mode: fixedIdentity !== undefined ? 'fixed' : uidInput ? 'uid' : 'unavailable', name: headingName || undefined, uid, uidEditable, ...(profilePath ? { profilePath } : {}) };
  const rows = Array.from(history?.querySelectorAll<HTMLElement>('.o-dm-message') || []);
  let incomplete = false;
  for (const row of rows) {
    const id = row.dataset.dmId;
    const body = row.querySelector('.o-message-body');
    if (!id || !/^[1-9]\d*$/.test(id) || !body || !body.textContent?.trim()) { incomplete = true; continue; }
    result.messages.push({ id, body: body.textContent.replace(/\r\n?/g, '\n').trim(), mine: row.classList.contains('is-mine'), unread: Boolean(row.querySelector('.o-dm-msg-unread')), time: text(row.querySelector('time')) || undefined, author: text(row.querySelector('header a')) || undefined, avatar: safeAvatar(row.querySelector('img')?.getAttribute('src') || null, sourcePath) });
  }
  const empty = history?.querySelector('.o-dm-first');
  result.historyUnavailable = !history || incomplete || (rows.length === 0 && !empty);
  if (empty && !rows.length) result.emptyText = text(empty);
  for (const link of history?.querySelectorAll<HTMLAnchorElement>('nav a[href], .o-dm-history-nav a[href]') || []) {
    try { const destination = messageThreadPath(new URL(link.getAttribute('href')!, new URL(sourcePath, FORUM_ORIGIN)).href); result.historyLinks.push({ label: text(link) || '查看会话记录', path: destination }); } catch { /* Keep unknown destinations in the full conversation. */ }
  }
  const csrfUsable = csrfValid(csrf);
  const identityMatches = fixedIdentity !== undefined && identityValid(fixedIdentity) && Boolean(headingName && headingIdentity && fixedIdentity === headingIdentity) && (!uidInput?.value || !headingUid || uidValue(uidInput.value) === headingUid);
  const uidUsable = fixedIdentity === undefined && uidInput && !uidInput.matches(':disabled') && (uid || uidEditable);
  const recognizableCompose = compose && area && validForm(compose) && value(initial, 'action') === 'dm_send' && !area.matches(':disabled') && !area.readOnly;
  if ((!result.historyUnavailable || (recognizableCompose && uidUsable)) && (history || recognizableCompose)) result.status = 'ready';
  if (result.status === 'ready' && csrfUsable && recognizableCompose && (identityMatches || uidUsable)) {
    secret.sendFields = initial; secret.bodyName = area.name; secret.fixedIdentity = identityMatches ? fixedIdentity : undefined;
    result.send = { enabled: true, maxLength: Math.min(2000, area.maxLength > 0 ? area.maxLength : 2000) };
  } else if (fixedIdentity !== undefined && !identityMatches) result.send.reason = '会话对方身份与原表单不一致，请在完整会话核对。';
  // The public script copies this exact original form. Without an actual peer binding
  // we cannot recreate its hidden context or infer which unread messages it addresses.
  const readForm = doc.querySelector<HTMLFormElement>('.o-dm-heading-actions form');
  const readFields = readForm ? fields(readForm) : [];
  // The forum's visibility handler supplies the page token when the original
  // receipt form omits it. Do not replace an explicitly invalid form token.
  const readToken = value(readFields, '_csrf') ?? csrf;
  if (result.status === 'ready' && identityMatches && readForm && validForm(readForm) && value(readFields, 'action') &&
      csrfValid(readToken) && value(readFields, 'to_identity') === fixedIdentity) {
    secret.receipt = { csrf: readToken, fields: readFields, busy: false, stale: false, retryAt: 0, confirmed: new Set() };
    result.read = { enabled: true };
  }
  return result;
}

async function timed<T>(signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>, timeout = 20000): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, timeout);
  try { return await work(controller.signal); } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export async function loadMessageThread(path: string, signal?: AbortSignal): Promise<MessageThreadData> {
  const sourcePath = messageThreadPath(path);
  try {
    return await timed(signal, async (requestSignal) => {
      const response = await fetch(requestPath(sourcePath), { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', signal: requestSignal, headers: { Accept: 'text/html' } });
      if (response.status === 401) return parseMessageThread('<body data-page="login"></body>', sourcePath);
      if ([403, 404, 410].includes(response.status)) throw new MessageThreadError('会话已不可用或当前账号没有访问权限。');
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new MessageThreadError('私信页面暂未能读取，请稍后重试。', 'network');
      const html = await response.text();
      if (html.length > 3_000_000) throw new MessageThreadError('会话记录较多，请在完整会话查看。');
      return parseMessageThread(html, sourcePath);
    });
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (error instanceof MessageThreadError) throw error;
    throw new MessageThreadError('私信连接中断或超时，请保留输入后重试。', 'network');
  }
}
function usable(context: MessageThreadData, receipt = false): Secret {
  if (context.status === 'guest') throw new MessageThreadError('登录后可查看和发送私信。', 'login_required');
  const secret = contexts.get(context);
  const state = receipt ? secret?.receipt : secret;
  if (!secret || secret.sent || state?.stale) throw new MessageThreadError('请先刷新会话核对结果，再继续操作。', 'expired', true);
  if (state?.busy) throw new MessageThreadError('上一项操作尚未完成，请稍候。', 'busy');
  if (state && state.retryAt > Date.now()) throw new MessageThreadError('操作较频繁，请保留草稿稍后重试。', 'rate_limited', false, Math.ceil((state.retryAt - Date.now()) / 1000));
  return secret;
}
async function post(secret: RequestState, original: Field[], signal: AbortSignal | undefined, mutation: boolean, timeout = 20000): Promise<Record<string, unknown>> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const data = original.map((field) => ({ ...field }));
  set(data, '_csrf', secret.csrf);
  const body = new FormData(); for (const field of data) body.append(field.name, field.value);
  secret.busy = true;
  let sent = false;
  try {
    return await timed(signal, async (requestSignal) => {
      sent = true;
      const response = await fetch(requestPath('/actions/community'), { method: 'POST', body, credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: requestSignal, headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
      let result: Record<string, unknown> | undefined;
      if (response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
        try { const raw = await response.text(); const candidate = raw.length <= 1_000_000 ? JSON.parse(raw) as unknown : null; if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) result = candidate as Record<string, unknown>; } catch { /* An incomplete acknowledgement remains unconfirmed. */ }
      }
      if (!response.ok || result?.ok === false || (typeof result?.error === 'string' && result.error.trim())) {
        const reload = [401, 403, 409].includes(response.status) || response.status >= 500;
        if (reload && mutation) secret.stale = true;
        let message = typeof result?.error === 'string' && result.error.length <= 500 && response.status < 500 ? result.error : response.status === 429 ? '操作较频繁，请保留输入并稍后重试。' : '操作未获确认，请保留输入，刷新后核对。';
        for (const field of data) if (/csrf|token|operation|draft/.test(field.name) && field.value.length >= 8) message = message.split(field.value).join('••••');
        const retry = Number(response.headers.get('Retry-After'));
        if (response.status === 429 && Number.isFinite(retry) && retry > 0 && retry <= 3600) secret.retryAt = Date.now() + retry * 1000;
        throw new MessageThreadError(message, response.status === 401 ? 'login_required' : response.status === 429 ? 'rate_limited' : reload ? 'expired' : 'invalid_input', reload, secret.retryAt > Date.now() ? Math.ceil((secret.retryAt - Date.now()) / 1000) : undefined);
      }
      if (!result) throw new MessageThreadError('服务未返回可核验结果，请保留草稿并刷新会话核对。', mutation ? 'uncertain' : 'network', mutation);
      return result;
    }, timeout);
  } catch (error) {
    if (error instanceof MessageThreadError) { if (mutation && error.requiresReload) secret.stale = true; throw error; }
    if (mutation && sent) secret.stale = true;
    throw new MessageThreadError('请求中断，结果尚未确认。请保留草稿，先刷新核对，勿重复发送。', mutation && sent ? 'uncertain' : 'network', mutation && sent);
  } finally { secret.busy = false; }
}

export async function verifyMessageRecipient(context: MessageThreadData, enteredUid: string, signal?: AbortSignal): Promise<RecipientConfirmation> {
  const secret = usable(context);
  const uid = uidValue(enteredUid);
  if (!context.send.enabled || !secret.sendFields || context.recipient.mode !== 'uid' || !uid || (!context.recipient.uidEditable && uid !== context.recipient.uid)) throw new MessageThreadError('请填写原表单允许的有效 UID。', 'invalid_input');
  const result = await post(secret, [{ name: 'action', value: 'identity_lookup' }, { name: 'uid', value: uid }], signal, false, 8000);
  if (!identityValid(result.identity) || uidValue(result.uid) !== uid || typeof result.nickname !== 'string' || !result.nickname.trim() || result.nickname.length > 200 || !integer(result.registered_at) || !integer(result.generation) || result.generation < 1) throw new MessageThreadError('收件人资料无法完整核验，请在完整会话中确认 UID 和身份。');
  const confirmation = Object.freeze({ uid, nickname: result.nickname, registeredAt: result.registered_at, generation: result.generation });
  confirmations.set(confirmation, { secret, identity: result.identity, uid });
  return confirmation;
}

export async function sendThreadMessage(context: MessageThreadData, input: { body: string; uid?: string; confirmation?: RecipientConfirmation }, signal?: AbortSignal): Promise<{ status: 'confirmed'; location: string; message: string }> {
  const secret = usable(context);
  if (!context.send.enabled || !secret.sendFields || !secret.bodyName) throw new MessageThreadError(context.send.reason || '请在完整会话中发送。');
  const maxLength = Math.min(2000, context.send.maxLength);
  if (!input.body.trim() || Array.from(input.body).length > maxLength) throw new MessageThreadError(`请输入 1 至 ${maxLength} 字的私信内容。`, 'invalid_input');
  const data = secret.sendFields.map((field) => ({ ...field }));
  set(data, secret.bodyName, input.body);
  if (context.recipient.mode === 'uid') {
    const confirmation = input.confirmation && confirmations.get(input.confirmation);
    const uid = uidValue(input.uid);
    if (!confirmation || confirmation.secret !== secret || confirmation.uid !== uid) throw new MessageThreadError('请先核验 UID，确认收件人身份后再次点击发送。', 'invalid_input');
    set(data, 'to', confirmation.uid); set(data, 'to_identity', confirmation.identity);
  } else if (!secret.fixedIdentity || value(data, 'to_identity') !== secret.fixedIdentity) throw new MessageThreadError('收件人身份已变化，请刷新核对。', 'expired', true);
  const result = await post(secret, data, signal, true);
  let destination: string | undefined;
  if (typeof result.location === 'string') { try { destination = messageThreadPath(new URL(result.location, new URL(context.sourcePath, FORUM_ORIGIN)).href); } catch { /* A generic success string is insufficient to clear the draft. */ } }
  if (!destination) { secret.stale = true; throw new MessageThreadError('发送结果尚未确认，请保留草稿并刷新会话，勿重复发送。', 'uncertain', true); }
  secret.sent = true;
  return { status: 'confirmed', location: destination, message: '私信已发送' };
}

// The translucent header overlaps the scroll surface. Use the same clipped
// bounds for the jump/read affordance and the actual acknowledgement.
export function visibleThreadUnread(context: MessageThreadData, viewport: HTMLElement): string[] {
  const bounds = viewport.getBoundingClientRect();
  const header = viewport.previousElementSibling;
  const top = Math.max(0, bounds.top, header?.matches('.oo-thread-toolbar') ? header.getBoundingClientRect().bottom : 0);
  const bottom = Math.min(window.innerHeight, bounds.bottom);
  const left = Math.max(0, bounds.left), right = Math.min(window.innerWidth, bounds.right);
  if (top >= bottom || left >= right) return [];
  const confirmed = contexts.get(context)?.receipt?.confirmed;
  const incoming = new Set(context.messages.filter(m => m.unread && !m.mine && !confirmed?.has(m.id)).map(m => m.id));
  const ids: string[] = [];
  for (const row of viewport.querySelectorAll<HTMLElement>('[data-thread-message-id]')) {
    const id = row.dataset.threadMessageId;
    if (!id || !incoming.has(id) || row.closest('[hidden],[inert],[aria-hidden="true"]')) continue;
    const content = row.querySelector<HTMLElement>('[data-thread-message-body]') || row;
    const rect = content.getBoundingClientRect();
    const shown = Math.min(bottom, rect.bottom) - Math.max(top, rect.top);
    if (rect.height <= 0 || rect.width <= 0 || rect.right <= left || rect.left >= right ||
        shown < Math.min(rect.height, bottom - top) * 0.45) continue;
    const style = getComputedStyle(content);
    if (style.display === 'none' || style.visibility !== 'visible') continue;
    incoming.delete(id);
    ids.push(id);
    if (ids.length === 20) break;
  }
  return ids;
}

export async function markVisibleThreadRead(context: MessageThreadData, viewport: HTMLElement, signal?: AbortSignal): Promise<{ context: MessageThreadData; peerUnread: number; letterUnread: number }> {
  const secret = usable(context, true);
  const receipt = secret.receipt;
  if (!context.read.enabled || !receipt) throw new MessageThreadError(context.read.reason || '请在完整会话中处理已读状态。');
  if (document.visibilityState !== 'visible' || !document.hasFocus() || viewport.dataset.threadPath !== context.sourcePath || viewport.closest('[hidden],[inert],[aria-hidden="true"]')) throw new MessageThreadError('请在当前可见会话中核对消息后操作。', 'invalid_input');
  const ids = visibleThreadUnread(context, viewport);
  if (!ids.length) throw new MessageThreadError('只能标记当前已显示、尚未确认已读的消息。', 'invalid_input');
  const data = receipt.fields.filter(field => field.name !== 'visible_ids[]');
  set(data, 'action', 'dm_read_visible'); for (const id of ids) data.push({ name: 'visible_ids[]', value: id });
  const result = await post(receipt, data, signal, false);
  if (!integer(result.peer_unread) || !integer(result.letter_unread)) throw new MessageThreadError('已读状态尚未确认，请在完整会话核对。', 'uncertain', true);
  for (const id of ids) receipt.confirmed.add(id);
  const updated = { ...context, messages: context.messages.map(message =>
    message.unread && !message.mine && receipt.confirmed.has(message.id) ? { ...message, unread: false } : message) };
  contexts.set(updated, secret);
  return { context: updated, peerUnread: result.peer_unread, letterUnread: result.letter_unread };
}
