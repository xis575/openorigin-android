import { FORUM_ORIGIN, forumUrl } from './native';

export type TopicAction = 'like' | 'bookmark' | 'rate' | 'reply';
export interface TopicToggleState { enabled: boolean; active: boolean; reason?: string }
export interface TopicRatingState { enabled: boolean; score: number; average?: number; count?: number; distribution: Record<string, number>; reason?: string }
export interface TopicReplyTarget { key: string; label: string; parentId: string; quoteType: string; quoteId: string; anchorId?: string }
export interface TopicReplyState { enabled: boolean; maxLength?: number; supportsImages: boolean; targets: TopicReplyTarget[]; reason?: string }
export interface TopicActionContext {
  status: 'ready' | 'login_required' | 'unsupported';
  sourcePath: string;
  topicId: string;
  authenticated: boolean;
  locked: boolean;
  actions: { like: TopicToggleState; bookmark: TopicToggleState; rate: TopicRatingState; reply: TopicReplyState };
}
export interface TopicActionFields { desiredState?: boolean; score?: number; reply?: string; replyTarget?: string }
export interface TopicReplyImage { key: string; name: string; state: 'queued' | 'uploading' | 'done' | 'failed'; error?: string }
export interface TopicActionResult {
  status: 'confirmed';
  action: TopicAction;
  message: string;
  context: TopicActionContext;
  active?: boolean;
  count?: number;
  rating?: TopicRatingState;
  location?: string;
  refreshRequired: boolean;
}
export type CommunityActionErrorCode = 'login_required' | 'unavailable' | 'context_expired' | 'invalid_input' | 'busy' | 'rate_limited' | 'permission_denied' | 'conflict' | 'uncertain' | 'network';
export class CommunityActionError extends Error {
  readonly code: CommunityActionErrorCode;
  readonly requiresReload: boolean;
  readonly retryAfter?: number;
  readonly serverCode?: string;
  constructor(message: string, options: { code?: CommunityActionErrorCode; requiresReload?: boolean; retryAfter?: number; serverCode?: string } = {}) {
    super(message);
    this.name = 'CommunityActionError';
    this.code = options.code || 'unavailable';
    this.requiresReload = options.requiresReload || false;
    this.retryAfter = options.retryAfter;
    this.serverCode = options.serverCode;
  }
}

interface Field { name: string; value: string }
interface Descriptor { serverAction: string; fields: Field[] }
interface PrivateContext {
  csrf: string;
  accountKey: string;
  descriptors: Partial<Record<TopicAction, Descriptor>>;
  stale: Set<TopicAction>;
  shared: { busy: boolean; uncertain: Set<TopicAction>; images: TopicReplyImage[] };
}

// Tokens and original hidden form values are intentionally absent from serializable UI state.
const privateContexts = new WeakMap<TopicActionContext, PrivateContext>();
const privateImages = new WeakMap<TopicReplyImage, { file: File; operation: string; id?: string; owner: PrivateContext['shared'] }>();
const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() || '';
const numeric = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) ? value : typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : undefined;
const csrfValid = (value: string) => value.length >= 8 && value.length <= 4096 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]');
const object = (value: unknown): Record<string, unknown> | undefined => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

export function topicActionPath(path: string): string {
  const url = new URL(forumUrl(path));
  if (url.pathname !== '/msg' || !/^[1-9]\d*$/.test(url.searchParams.get('id') || '')) throw new CommunityActionError('帖子链接无效。', { code: 'invalid_input' });
  return url.pathname + url.search + url.hash;
}

function requestPath(path: string): string {
  const url = new URL(forumUrl(path));
  return (import.meta.env.DEV ? '/forum' : '') + url.pathname + url.search;
}

function fieldValue(fields: Field[], name: string): string | undefined { return fields.find(field => field.name === name)?.value; }
function setField(fields: Field[], name: string, value: string): void {
  const index = fields.findIndex(candidate => candidate.name === name);
  if (index < 0) { fields.push({ name, value }); return; }
  fields[index].value = value;
  for (let i = fields.length - 1; i > index; i--) if (fields[i].name === name) fields.splice(i, 1);
}

function formFields(form: HTMLFormElement): Field[] {
  const fields: Field[] = [];
  for (const element of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[name], textarea[name], select[name]')) {
    if (!element.name || element.name.length > 100 || element.matches(':disabled')) continue;
    if (element instanceof HTMLInputElement && (['file', 'submit', 'button', 'reset'].includes(element.type) || (['checkbox', 'radio'].includes(element.type) && !element.checked))) continue;
    if (element instanceof HTMLSelectElement) {
      for (const option of Array.from(element.selectedOptions)) if (!option.disabled) fields.push({ name: element.name, value: option.value });
    } else fields.push({ name: element.name, value: element.value });
  }
  return fields;
}

function usableForm(form: HTMLFormElement, topicId: string): Descriptor | undefined {
  const declaredAction = form.getAttribute('action');
  try { if (declaredAction && new URL(forumUrl(declaredAction)).pathname !== '/actions/community') return undefined; }
  catch { return undefined; }
  const fields = formFields(form);
  const action = fieldValue(fields, 'action');
  if (!action || !/^[a-z_]{1,64}$/.test(action)) return undefined;
  const id = fieldValue(fields, 'id') || fieldValue(fields, 'topic_id');
  if (id !== topicId) return undefined;
  return { serverAction: action, fields };
}

// Compare the same member markers used by the forum header and activity poller.
// Keep the markers private and do not use display names, which can be edited.
function replyAccountKey(doc: Document) {
  const account = doc.querySelector('meta[name="xp-member"]')?.getAttribute('data-account') || '';
  const href = doc.querySelector('.o-account a[href*="/user?identity="]')?.getAttribute('href');
  let profile = '';
  if (href) {
    try { profile = new URL(forumUrl(href)).searchParams.get('identity') || ''; }
    catch { /* An external link is not a member identity. */ }
  }
  return JSON.stringify([account, profile]);
}

export function parseTopicActionContext(html: string, path: string): TopicActionContext {
  const sourcePath = topicActionPath(path);
  const topicId = new URL(sourcePath, FORUM_ORIGIN).searchParams.get('id')!;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  const post = doc.querySelector('.o-op-card, .o-ui-post-card');
  const login = Boolean(doc.querySelector('form[action="/actions/login"], .o-header-actions a.o-login'));
  const authenticated = Boolean(doc.querySelector('details.o-account, .o-account, [data-feedback-logged-in="1"]'));
  const rating = doc.querySelector<HTMLElement>('[data-topic-rating]');
  const status = post ? 'ready' : login ? 'login_required' : 'unsupported';
  const reason = login && !authenticated ? '登录后可操作' : status !== 'ready' ? '当前页面未提供此操作' : '当前账号或帖子未提供此操作';
  const context: TopicActionContext = {
    status, sourcePath, topicId, authenticated,
    locked: Boolean(post?.querySelector('.o-locked-content, .o-guest-gate')),
    actions: {
      like: { enabled: false, active: false, reason },
      bookmark: { enabled: false, active: false, reason },
      rate: { enabled: false, score: Number(rating?.dataset.myScore || 0) || 0, distribution: {}, reason: text(rating?.querySelector('.o-star-hint, [data-star-hint]')) || reason },
      reply: { enabled: false, supportsImages: false, targets: [], reason },
    },
  };
  const secret: PrivateContext = { csrf, accountKey: replyAccountKey(doc), descriptors: {}, stale: new Set(), shared: { busy: false, uncertain: new Set(), images: [] } };
  privateContexts.set(context, secret);
  if (status !== 'ready' || !csrfValid(csrf)) return context;

  for (const [action, serverAction] of [['like', 'react'], ['bookmark', 'bookmark']] as const) {
    const form = Array.from(post!.querySelectorAll<HTMLFormElement>('form[data-v2-form]')).find(candidate => candidate.querySelector<HTMLInputElement>('input[name="action"]')?.value === serverAction);
    if (!form) continue;
    const descriptor = usableForm(form, topicId);
    if (!descriptor) continue;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"], button:not([type])');
    const disabled = !button || button.matches(':disabled');
    const desired = fieldValue(descriptor.fields, 'desired_state');
    const active = button?.getAttribute('aria-pressed') === 'true' || (button?.getAttribute('aria-pressed') !== 'false' && desired === '0');
    context.actions[action] = { enabled: !disabled, active, ...(disabled ? { reason: button?.getAttribute('title') || text(form.querySelector('output')) || reason } : {}) };
    if (!disabled) secret.descriptors[action] = descriptor;
  }

  const average = numeric(text(rating?.querySelector('[data-star-avg]')));
  const count = numeric(text(rating?.querySelector('[data-star-cnt]')).match(/\d+/)?.[0]);
  if (average !== undefined) context.actions.rate.average = average;
  if (count !== undefined) context.actions.rate.count = count;
  rating?.querySelectorAll<HTMLElement>('[data-star-bar]').forEach(row => {
    const key = row.dataset.starBar;
    const value = numeric(text(row.querySelector('.o-star-bar-cnt')));
    if (key && /^[1-5]$/.test(key) && value !== undefined) context.actions.rate.distribution[key] = value;
  });
  if (rating?.dataset.mode === 'member' && rating.dataset.topic === topicId && /^\d+$/.test(rating.dataset.visibility || '') && rating.querySelector('button[data-star]:not([disabled])')) {
    secret.descriptors.rate = { serverAction: 'rate_topic', fields: [
      { name: 'action', value: 'rate_topic' }, { name: 'topic_id', value: topicId },
      { name: 'expected_visibility_version', value: rating.dataset.visibility! }, { name: 'score', value: String(context.actions.rate.score) },
    ] };
    context.actions.rate.enabled = true;
    delete context.actions.rate.reason;
  }

  const compose = doc.querySelector<HTMLFormElement>('form[data-reply-compose][data-v2-form]');
  const textarea = compose?.querySelector<HTMLTextAreaElement>('textarea[name="reply"]');
  const replyDescriptor = compose ? usableForm(compose, topicId) : undefined;
  if (compose && textarea && replyDescriptor && !textarea.matches(':disabled') && !textarea.readOnly) {
    secret.descriptors.reply = replyDescriptor;
    context.actions.reply = {
      enabled: true,
      ...(textarea.maxLength > 0 ? { maxLength: textarea.maxLength } : {}),
      supportsImages: Boolean(compose.querySelector('[data-reply-image-input]:not([disabled])') && fieldValue(replyDescriptor.fields, 'image_draft') && /^\d+$/.test(fieldValue(replyDescriptor.fields, 'expected_visibility_version') || '')),
      targets: Array.from(doc.querySelectorAll<HTMLElement>('[data-reply-to]')).flatMap(button => {
        const quoteId = button.dataset.replyTo;
        const parentId = button.dataset.parent || '0';
        const quoteType = button.dataset.quoteType || '';
        if (!quoteId || !/^\d+$/.test(quoteId) || !/^\d+$/.test(parentId) || !/^[a-z_]*$/.test(quoteType) || button.matches(':disabled')) return [];
        const anchorId = button.closest('.o-reply[id], .o-reply-child[id]')?.id;
        return [{ key: `${quoteType}:${quoteId}:${parentId}`, label: button.dataset.replyLabel || text(button) || '回复留言', parentId, quoteType, quoteId, ...(anchorId ? { anchorId } : {}) }];
      }),
    };
  }
  if (Object.values(secret.descriptors).length) context.authenticated = true;
  return context;
}

async function timed<T>(signal: AbortSignal | undefined, callback: (signal: AbortSignal) => Promise<T>, milliseconds = 20_000): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, milliseconds);
  try { return await callback(controller.signal); }
  finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

export async function loadTopicActionContext(path: string, signal?: AbortSignal): Promise<TopicActionContext> {
  const sourcePath = topicActionPath(path);
  try {
    return await timed(signal, async requestSignal => {
      const response = await fetch(requestPath(sourcePath), { signal: requestSignal, credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', headers: { Accept: 'text/html' } });
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new CommunityActionError('暂时无法取得帖子互动状态，请稍后重试。', { code: response.status === 401 ? 'login_required' : 'network' });
      return parseTopicActionContext(await response.text(), sourcePath);
    });
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (error instanceof CommunityActionError) throw error;
    throw new CommunityActionError('连接中断，暂时无法取得互动状态。', { code: 'network' });
  }
}

function errorForResponse(status: number, payload: Record<string, unknown> | undefined, retryAfter: string | null, secrets: string[]): CommunityActionError {
  const messages: Record<number, string> = { 400: '请核对填写内容。', 401: '请先登录后再操作。', 403: '当前操作未获允许，或页面校验已失效。', 409: '帖子状态已变化，请刷新后核对。', 413: '提交内容超过限制。', 422: '提交内容未通过检查。', 429: '操作较频繁，请保留输入并稍后重试。' };
  let message = messages[status] || '提交结果暂无法确认，请先刷新核对，避免重复提交。';
  if (typeof payload?.error === 'string' && payload.error.length <= 500 && status < 500) message = payload.error.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() || message;
  for (const secret of secrets) if (secret.length >= 8) message = message.split(secret).join('••••');
  const retry = Number.parseInt(retryAfter || '', 10);
  const seconds = status === 429 && Number.isFinite(retry) && retry > 0 && retry <= 3600 ? retry : undefined;
  const serverCode = typeof payload?.code === 'string' && /^[a-z_\d-]{1,80}$/.test(payload.code) ? payload.code : undefined;
  return new CommunityActionError(message, {
    code: status === 401 ? 'login_required' : status === 403 ? 'permission_denied' : status === 409 ? 'conflict' : status === 429 ? 'rate_limited' : status >= 500 || status === 0 ? 'uncertain' : 'unavailable',
    requiresReload: [401, 403, 409].includes(status) || status >= 500 || status === 0,
    ...(seconds ? { retryAfter: seconds } : {}), ...(serverCode ? { serverCode } : {}),
  });
}

function ratingSummary(value: unknown, previous: TopicRatingState): TopicRatingState | undefined {
  const summary = object(value);
  const score = numeric(summary?.my_score);
  if (!summary || score === undefined || !Number.isInteger(score) || score < 0 || score > 5) return undefined;
  const average = numeric(summary.avg);
  const count = numeric(summary.count);
  const rawDistribution = object(summary.dist);
  const distribution: Record<string, number> = {};
  for (const key of ['1', '2', '3', '4', '5']) {
    const amount = numeric(rawDistribution?.[key]);
    if (amount !== undefined && Number.isInteger(amount) && amount >= 0) distribution[key] = amount;
  }
  return { ...previous, score, distribution, ...(average !== undefined ? { average } : {}), ...(count !== undefined ? { count } : {}) };
}

function nextContext(context: TopicActionContext, secret: PrivateContext): [TopicActionContext, PrivateContext] {
  const next: TopicActionContext = {
    ...context, actions: { like: { ...context.actions.like }, bookmark: { ...context.actions.bookmark }, rate: { ...context.actions.rate, distribution: { ...context.actions.rate.distribution } }, reply: { ...context.actions.reply, targets: [...context.actions.reply.targets] } },
  };
  const hidden: PrivateContext = { ...secret, descriptors: {}, stale: new Set(secret.stale) };
  for (const action of ['like', 'bookmark', 'rate', 'reply'] as const) {
    const descriptor = secret.descriptors[action];
    if (descriptor) hidden.descriptors[action] = { ...descriptor, fields: descriptor.fields.map(field => ({ ...field })) };
  }
  privateContexts.set(next, hidden);
  return [next, hidden];
}

export function mergeTopicReplyTargets(current: TopicActionContext, page: TopicActionContext): TopicActionContext {
  return mergeReplyTargets(current, page, 'same-draft');
}

// A background GET may render a fresh image_draft and operation_id every time.
// Import quote targets only. The incoming form is never the authority for edits,
// existing uploads, or submission, even when the original composer has no text.
export function mergeDiscussionReplyTargets(current: TopicActionContext, page: TopicActionContext): TopicActionContext {
  return mergeReplyTargets(current, page, 'discussion');
}

function mergeReplyTargets(current: TopicActionContext, page: TopicActionContext, mode: 'same-draft' | 'discussion'): TopicActionContext {
  const original = privateContexts.get(current), incoming = privateContexts.get(page);
  const descriptor = original?.descriptors.reply, pageDescriptor = incoming?.descriptors.reply;
  const incompatible = () => new CommunityActionError('讨论权限或回复对象已变化。未发表输入仍保留，请刷新核对后重新选择回复对象。', { code: 'context_expired', requiresReload: true });
  if (!original || !incoming || !descriptor || !pageDescriptor || current.topicId !== page.topicId ||
      current.status !== 'ready' || page.status !== 'ready' || current.locked || page.locked ||
      !current.authenticated || !page.authenticated || !current.actions.reply.enabled || !page.actions.reply.enabled) throw incompatible();
  if (original.shared.busy || incoming.shared.busy) throw new CommunityActionError('当前互动尚未确认，请等待完成后刷新核对讨论。未发表输入仍保留。', { code: 'busy', requiresReload: mode === 'same-draft' });
  if (original.stale.has('reply') || incoming.stale.has('reply') || original.shared.uncertain.has('reply') || incoming.shared.uncertain.has('reply')) throw incompatible();
  const version = fieldValue(descriptor.fields, 'expected_visibility_version');
  if (!csrfValid(original.csrf) || original.csrf !== incoming.csrf || original.accountKey !== incoming.accountKey ||
      descriptor.serverAction !== pageDescriptor.serverAction || !version || !/^\d+$/.test(version) ||
      version !== fieldValue(pageDescriptor.fields, 'expected_visibility_version') ||
      current.actions.reply.maxLength !== page.actions.reply.maxLength ||
      current.actions.reply.supportsImages !== page.actions.reply.supportsImages ||
      ['parent_id', 'quote_type', 'quote_id'].some(name => fieldValue(descriptor.fields, name) === undefined ||
        fieldValue(pageDescriptor.fields, name) === undefined)) throw incompatible();
  const draft = fieldValue(descriptor.fields, 'image_draft'), nextDraft = fieldValue(pageDescriptor.fields, 'image_draft');
  if (draft !== nextDraft && (mode === 'same-draft' || !draft?.trim() || !nextDraft?.trim())) throw incompatible();
  const targets = current.actions.reply.targets.map(target => ({ ...target }));
  for (const target of page.actions.reply.targets) {
    const previous = targets.find(candidate => candidate.key === target.key || Boolean(target.anchorId && candidate.anchorId === target.anchorId));
    if (previous) {
      if (previous.key !== target.key || previous.parentId !== target.parentId || previous.quoteType !== target.quoteType || previous.quoteId !== target.quoteId || previous.anchorId !== target.anchorId) throw incompatible();
    } else targets.push({ ...target });
  }
  const merged: TopicActionContext = { ...current, actions: { ...current.actions, reply: { ...current.actions.reply, targets } } };
  // Keep submission, image and stale state shared with the original authority.
  privateContexts.set(merged, original);
  return merged;
}

export async function performTopicAction(context: TopicActionContext, action: TopicAction, values: TopicActionFields = {}, signal?: AbortSignal): Promise<TopicActionResult> {
  const secret = privateContexts.get(context);
  if (!secret) throw new CommunityActionError('互动状态已失效，请刷新帖子后重试。', { code: 'context_expired', requiresReload: true });
  const capability = context.actions[action];
  const descriptor = secret.descriptors[action];
  if (!capability?.enabled || !descriptor) throw new CommunityActionError(capability?.reason || '当前页面未提供此操作。', { code: !context.authenticated ? 'login_required' : 'unavailable' });
  if (secret.stale.has(action) || secret.shared.uncertain.has(action)) throw new CommunityActionError('请先刷新帖子核对互动状态，避免重复提交。', { code: 'context_expired', requiresReload: true });
  if (secret.shared.busy) throw new CommunityActionError('上一项操作尚未完成，请稍候。', { code: 'busy' });
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const allowed = action === 'rate' ? ['score'] : action === 'reply' ? ['reply', 'replyTarget'] : ['desiredState'];
  if (Object.keys(values).some(key => !allowed.includes(key))) throw new CommunityActionError('互动参数不符合当前操作。', { code: 'invalid_input' });
  const fields = descriptor.fields.map(field => ({ ...field }));
  setField(fields, '_csrf', secret.csrf);
  if (action === 'like' || action === 'bookmark') {
    if (values.desiredState !== undefined) {
      if (typeof values.desiredState !== 'boolean' || fieldValue(fields, 'desired_state') === undefined) throw new CommunityActionError('此页面暂未提供可确认的切换状态，请刷新后重试。', { code: 'context_expired', requiresReload: true });
      setField(fields, 'desired_state', values.desiredState ? '1' : '0');
    }
  } else if (action === 'rate') {
    if (!Number.isInteger(values.score) || values.score! < 0 || values.score! > 5) throw new CommunityActionError('请选择 1 至 5 星，或用 0 撤销评分。', { code: 'invalid_input' });
    setField(fields, 'score', String(values.score));
  } else {
    const reply = values.reply;
    if (secret.shared.images.some(image => image.state !== 'done')) throw new CommunityActionError('请先完成或移除未确认的图片。', { code: 'invalid_input' });
    if (typeof reply !== 'string' || (!reply.trim() && !secret.shared.images.length)) throw new CommunityActionError('请先填写回复内容或上传图片。', { code: 'invalid_input' });
    if (reply.length > (context.actions.reply.maxLength || 100_000)) throw new CommunityActionError('回复内容超过当前页面的长度限制。', { code: 'invalid_input' });
    setField(fields, 'reply', reply);
    if (values.replyTarget) {
      const target = context.actions.reply.targets.find(candidate => candidate.key === values.replyTarget);
      if (!target || ['parent_id', 'quote_type', 'quote_id'].some(name => fieldValue(fields, name) === undefined)) throw new CommunityActionError('回复对象已变化，请刷新帖子后重新选择。', { code: 'context_expired', requiresReload: true });
      setField(fields, 'parent_id', target.parentId); setField(fields, 'quote_type', target.quoteType); setField(fields, 'quote_id', target.quoteId);
    }
  }
  const body = new FormData();
  for (const field of fields) body.append(field.name, field.value);
  secret.shared.busy = true;
  let sent = false;
  try {
    return await timed(signal, async requestSignal => {
      sent = true;
      const response = await fetch(requestPath('/actions/community'), { method: 'POST', body, signal: requestSignal, credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
      let payload: Record<string, unknown> | undefined;
      if (response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
        try { const raw = await response.text(); if (raw.length <= 2_000_000) payload = object(JSON.parse(raw) as unknown); } catch { /* An incomplete acknowledgement is uncertain. */ }
      }
      const secrets = [secret.csrf, ...fields.filter(field => /csrf|token|draft|operation/.test(field.name)).map(field => field.value)];
      if (!response.ok || payload?.ok === false || (typeof payload?.error === 'string' && payload.error.trim())) throw errorForResponse(response.ok ? 400 : response.status, payload, response.headers.get('Retry-After'), secrets);
      if (!payload) throw new CommunityActionError('服务已返回，但操作结果暂无法确认，请先刷新核对。', { code: 'uncertain', requiresReload: true });
      const [updated, hidden] = nextContext(context, secret);
      const result: TopicActionResult = { status: 'confirmed', action, message: '操作已完成', context: updated, refreshRequired: false };
      if (typeof payload.message === 'string' && payload.message.length <= 500) {
        result.message = payload.message.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim() || result.message;
        for (const value of secrets) if (value.length >= 8) result.message = result.message.split(value).join('••••');
      }
      if (action === 'like' || action === 'bookmark') {
        const active = payload.active === true || payload.active === 1 ? true : payload.active === false || payload.active === 0 ? false : undefined;
        if (active === undefined) throw new CommunityActionError('服务器未返回最新切换状态，请刷新核对。', { code: 'uncertain', requiresReload: true });
        result.active = active;
        updated.actions[action].active = active;
        const count = numeric(payload.count);
        if (count !== undefined && Number.isInteger(count) && count >= 0) result.count = count;
        if (fieldValue(hidden.descriptors[action]!.fields, 'desired_state') !== undefined) setField(hidden.descriptors[action]!.fields, 'desired_state', active ? '0' : '1');
      } else if (action === 'rate') {
        const summary = ratingSummary(payload.summary, context.actions.rate);
        if (!summary) throw new CommunityActionError('服务器未返回最新评分状态，请刷新核对。', { code: 'uncertain', requiresReload: true });
        updated.actions.rate = summary;
        result.rating = summary;
      } else {
        let location: string | undefined;
        if (typeof payload.location === 'string') {
          try {
            const url = new URL(payload.location, new URL(context.sourcePath, FORUM_ORIGIN));
            forumUrl(url.href);
            if (url.pathname === '/msg' && url.searchParams.get('id') === context.topicId) location = url.pathname + url.search + url.hash;
          } catch { /* Do not follow a response outside this thread. */ }
        }
        if (!location && payload.ok !== true) throw new CommunityActionError('回复结果暂无法确认，请先刷新留言，避免重复发表。', { code: 'uncertain', requiresReload: true });
        result.location = location;
        result.refreshRequired = true;
        secret.shared.images.length = 0;
        updated.actions.reply = { ...updated.actions.reply, enabled: false, reason: '回复已提交，刷新后可继续留言' };
        hidden.stale.add('reply');
      }
      secret.stale.add(action);
      hidden.stale.delete(action);
      if (action === 'reply') hidden.stale.add(action);
      return result;
    });
  } catch (error) {
    if (error instanceof CommunityActionError) {
      if (error.code === 'uncertain' || error.requiresReload) secret.shared.uncertain.add(action);
      throw error;
    }
    if (sent) secret.shared.uncertain.add(action);
    throw new CommunityActionError('请求中断，操作结果尚未确认。请保留输入，刷新核对后再决定是否重试。', { code: sent ? 'uncertain' : 'network', requiresReload: sent });
  } finally { secret.shared.busy = false; }
}

export function addTopicReplyImages(context: TopicActionContext, files: File[]): TopicReplyImage[] {
  const secret = privateContexts.get(context);
  if (!secret || !context.actions.reply.enabled || !context.actions.reply.supportsImages) throw new CommunityActionError('当前回复未提供图片上传。', { code: 'unavailable' });
  if (secret.shared.busy || secret.stale.has('reply') || secret.shared.uncertain.has('reply')) throw new CommunityActionError('请先完成当前操作并核对回复状态。', { code: 'busy' });
  if (!files.length || secret.shared.images.length + files.length > 4) throw new CommunityActionError('每次回复最多 4 张图片。', { code: 'invalid_input' });
  if (files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 15 * 1024 * 1024)) throw new CommunityActionError('请选择不超过 15 MB 的 JPEG、PNG 或 WebP 图片。', { code: 'invalid_input' });
  const items = files.map(file => {
    const operation = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
    const item: TopicReplyImage = { key: operation, name: file.name, state: 'queued' };
    privateImages.set(item, { file, operation, owner: secret.shared });
    return item;
  });
  secret.shared.images.push(...items);
  return items;
}

export function retainTopicReplyImages(previous: TopicActionContext, next: TopicActionContext): boolean {
  const original = privateContexts.get(previous), current = privateContexts.get(next);
  if (!original?.shared.images.length || original.shared === current?.shared) return true;
  const draft = original.descriptors.reply && fieldValue(original.descriptors.reply.fields, 'image_draft');
  if (!current || next.topicId !== previous.topicId || !next.actions.reply.supportsImages || !draft || fieldValue(current.descriptors.reply?.fields || [], 'image_draft') !== draft) return false;
  current.shared.images = original.shared.images;
  for (const item of current.shared.images) { const image = privateImages.get(item); if (image) image.owner = current.shared; }
  original.shared.images = [];
  return true;
}

export function replyImagesUseDifferentDraft(previous: TopicActionContext, next: TopicActionContext): boolean {
  const original = privateContexts.get(previous), current = privateContexts.get(next);
  const before = original?.descriptors.reply && fieldValue(original.descriptors.reply.fields, 'image_draft');
  const after = current?.descriptors.reply && fieldValue(current.descriptors.reply.fields, 'image_draft');
  return Boolean(before && after && before !== after && previous.topicId === next.topicId && next.actions.reply.enabled && next.actions.reply.supportsImages);
}

async function replyImageCall(context: TopicActionContext, item: TopicReplyImage, remove: boolean, signal?: AbortSignal): Promise<void> {
  const secret = privateContexts.get(context), image = privateImages.get(item), descriptor = secret?.descriptors.reply;
  if (!secret || !image || image.owner !== secret.shared || !secret.shared.images.includes(item) || !descriptor) throw new CommunityActionError('图片上下文已变化，请重新读取后核对。', { code: 'context_expired' });
  const draft = fieldValue(descriptor.fields, 'image_draft'), version = fieldValue(descriptor.fields, 'expected_visibility_version');
  if (!csrfValid(secret.csrf) || !draft || !version || remove && !image.id) throw new CommunityActionError('图片操作信息不完整。', { code: 'context_expired' });
  const body = new FormData();
  body.set('_csrf', secret.csrf); body.set('action', remove ? 'reply_image_remove' : 'reply_image_upload'); body.set('id', context.topicId); body.set('expected_visibility_version', version); body.set('draft_key', draft); body.set('operation_id', image.operation);
  if (remove) body.set('image_id', image.id!); else body.set('file', image.file);
  try {
    await timed(signal, async requestSignal => {
      const response = await fetch(requestPath('/actions/community'), { method: 'POST', body, signal: requestSignal, credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json' } });
      let payload: Record<string, unknown> | undefined;
      if (response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) { try { const raw = await response.text(); if (raw.length <= 100_000) payload = object(JSON.parse(raw)); } catch { /* Keep the original operation for acknowledgement retries. */ } }
      if (!response.ok || payload?.ok === false || payload?.error) throw errorForResponse(response.ok ? 400 : response.status, payload, response.headers.get('Retry-After'), [secret.csrf, draft, image.operation]);
      if (remove) {
        if (payload?.ok !== true && payload?.removed !== true) throw new CommunityActionError('图片移除结果尚未确认，请重试核对。', { code: 'uncertain' });
      } else {
        const id = String(payload?.id ?? '');
        if (!/^[1-9]\d{0,19}$/.test(id)) throw new CommunityActionError('图片上传结果尚未确认，请用原操作重试。', { code: 'uncertain' });
        image.id = id;
      }
    }, 45_000);
  } catch (failure) {
    if (failure instanceof CommunityActionError) throw failure;
    throw new CommunityActionError('图片操作结果尚未确认，请重试核对；文字已保留。', { code: 'uncertain' });
  }
}

export async function uploadTopicReplyImage(context: TopicActionContext, item: TopicReplyImage, signal?: AbortSignal): Promise<void> {
  const secret = privateContexts.get(context);
  if (!secret || secret.shared.busy) throw new CommunityActionError('上一项操作尚未完成。', { code: 'busy' });
  if (item.state === 'done') return;
  secret.shared.busy = true; item.state = 'uploading'; delete item.error;
  try { await replyImageCall(context, item, false, signal); item.state = 'done'; }
  catch (failure) { item.state = 'failed'; item.error = failure instanceof Error ? failure.message : '上传尚未确认。'; throw failure; }
  finally { secret.shared.busy = false; }
}

export async function removeTopicReplyImage(context: TopicActionContext, item: TopicReplyImage, signal?: AbortSignal): Promise<void> {
  const secret = privateContexts.get(context), image = privateImages.get(item);
  if (!secret || !image || secret.shared.busy) throw new CommunityActionError('上一项操作尚未完成。', { code: 'busy' });
  secret.shared.busy = true;
  try {
    // A timed-out upload may already exist; resolve its original id before removing it.
    if (!image.id) await replyImageCall(context, item, false, signal);
    await replyImageCall(context, item, true, signal);
    secret.shared.images.splice(secret.shared.images.indexOf(item), 1); privateImages.delete(item);
  } catch (failure) { item.error = failure instanceof Error ? failure.message : '移除尚未确认。'; throw failure; }
  finally { secret.shared.busy = false; }
}
