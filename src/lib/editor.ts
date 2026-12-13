import DOMPurify from 'dompurify';
import { FORUM_ORIGIN, forumUrl } from './native';

export type EditorValue = string | string[] | boolean;
export type EditorValues = Record<string, EditorValue>;
export interface EditorControl {
  key: string; name: string; label: string; type: string; value: EditorValue;
  required: boolean; disabled: boolean; readOnly: boolean; placeholder?: string;
  maxLength?: number; min?: string; max?: string; step?: string; pattern?: string;
  options?: { value: string; label: string; disabled: boolean }[];
  multiple?: boolean; asset?: boolean; bump?: boolean;
  choiceValue?: string; board?: boolean; tag?: boolean; event?: boolean; sectionId?: string;
}
export interface EditorAsset {
  key: string; kind: 'image' | 'txt' | 'zip'; label: string; url?: string;
  canInsert: boolean; canRemove: boolean; footerControl?: string; removeControl?: string;
}
export interface EditorContext {
  status: 'ready' | 'login_required' | 'unavailable'; sourcePath: string;
  mode: 'post' | 'edit_post'; reason?: string; controls: EditorControl[]; assets: EditorAsset[]; preservedAssetCount?: number;
  bodyKey?: string; titleKey?: string; visibilityKey?: string; bumpAllowed: boolean; bumpReason?: string;
  canPublish: boolean; canDraft: boolean; canPreview: boolean; tagLimits?: boolean;
  uploads: { image: boolean; txt: boolean; zip: boolean; reason?: string; textLimit: number; fileLimit: number; maxFileBytes: number };
  codeLanguages: { value: string; label: string }[];
}
export class EditorError extends Error {
  constructor(message: string, readonly code: 'invalid' | 'unavailable' | 'login_required' | 'busy' | 'uncertain' | 'conflict' | 'network' | 'cancelled' = 'unavailable', readonly requiresReload = false) { super(message); this.name = 'EditorError'; }
}
interface RawControl { sectionId?: string; key: string; name: string; type: string; disabled: boolean; readOnly: boolean; value: string; checked: boolean; values?: string[]; }
interface Secret { csrf: string; raw: RawControl[]; busy: boolean; blocked: boolean; id: string; hasId: boolean; hasImageGroup: boolean; retryFile?: File; transfer?: { cancel: () => Promise<void> } }
export interface EditorUploadProgress { loaded: number; total: number; percent?: number; phase: 'uploading' | 'resuming' | 'retrying' | 'finishing' | 'confirmed' | 'cancelling' | 'failed' }
const secrets = new WeakMap<EditorContext, Secret>();
const operations = new WeakMap<File, string>();
const clean = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const object = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const validToken = (value: string) => value.length >= 8 && value.length <= 4096 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]');
// Old posts and uploads may use the stored filename (e.g. 24 hex digits + .jpg).
// Accept a bounded filename, not a path, URL or Markdown expression.
const assetKey = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 160 && /^[\w-]+(?:\.[\w-]+)*$/.test(value);
export const editorLength = (value: string) => Array.from(value).length;
function pathOnly(path: string) { const url = new URL(forumUrl(path)); return url.pathname + url.search + url.hash; }
function transport(path: string) { const url = new URL(forumUrl(path)); return (import.meta.env.DEV ? '/forum' : '') + url.pathname + url.search; }
function mediaUrl(value: string): string | undefined { try { if (!value) return; const url = new URL(value, FORUM_ORIGIN); if (url.protocol !== 'https:' || url.username || url.password) return; return url.href; } catch { return; } }

export function parseEditorPage(html: string, path: string): EditorContext {
  const sourcePath = pathOnly(path);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const form = doc.querySelector<HTMLFormElement>('form[data-editor]');
  const login = doc.body.dataset.page === 'login' || Boolean(doc.querySelector('form[action="/actions/login"]'));
  const context: EditorContext = {
    status: form ? 'ready' : login ? 'login_required' : 'unavailable', sourcePath, mode: 'post',
    controls: [], assets: [], bumpAllowed: false, canPublish: false, canDraft: false, canPreview: false,
    uploads: { image: false, txt: false, zip: false, textLimit: 4, fileLimit: 10, maxFileBytes: 2147483648 }, codeLanguages: [],
  };
  if (!form) { context.reason = login ? '登录后可在应用内发帖或编辑。' : '服务器未提供可用的编辑表单，当前页面暂不能提交。'; return context; }
  try { if (form.getAttribute('action') && new URL(forumUrl(form.getAttribute('action')!)).pathname !== '/actions/community') throw new Error(); }
  catch { context.status = 'unavailable'; context.reason = '编辑器提交地址不受支持。'; return context; }
  const csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  const raw: RawControl[] = [];
  let unsupported = '';
  const boardInput = 'input[type="radio"][name="tag_board"]';
  const hasBoards = Boolean(form.querySelector(boardInput));
  const initialBoard = form.querySelector<HTMLInputElement>(boardInput + ':checked')?.value;
  const boardNames = new Map(Array.from(form.querySelectorAll<HTMLElement>('.o-tag-group[data-tag-section][data-board-name]'),
    group => [group.dataset.tagSection, group.dataset.boardName?.trim()]));
  context.tagLimits = hasBoards && Boolean(form.querySelector('[data-tag-picker] input[name="tags[]"]') && form.querySelector('[data-compose-err-summary]'));
  const nodes = Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[name],textarea[name],select[name]'));
  for (const [index, node] of nodes.entries()) {
    const key = `field-${index}`, type = node instanceof HTMLSelectElement ? 'select' : node instanceof HTMLTextAreaElement ? 'textarea' : node.type;
    if (['submit', 'button', 'reset', 'file', 'image'].includes(type)) { if (type === 'file' && node.required && !node.matches(':disabled')) unsupported = '当前表单包含尚未兼容的必填文件字段。'; continue; }
    if (!node.name || node.name.length > 160) { unsupported = '编辑器含有无法识别的字段。'; continue; }
    const checked = node instanceof HTMLInputElement && node.checked;
    const values = node instanceof HTMLSelectElement ? Array.from(node.selectedOptions).filter(option => !option.disabled && !option.closest('optgroup[disabled]')).map(option => option.value) : undefined;
    const board = node.matches(boardInput);
    const tag = hasBoards && type === 'checkbox' && node.name === 'tags[]';
    const eventWrap = hasBoards ? node.closest<HTMLElement>('[data-compose-event-sec]') : null;
    const sectionId = tag ? node.closest<HTMLElement>('[data-tag-section]')?.dataset.tagSection : eventWrap?.dataset.composeEventSec;
    // Only the forum's initially hidden, unmatched event is conditionally disabled.
    // A disabled fieldset or a visible disabled choice remains unavailable.
    const conditional = eventWrap?.hidden && sectionId && initialBoard && initialBoard !== sectionId
      && node instanceof HTMLInputElement && node.disabled && !node.closest('fieldset:disabled, [aria-disabled="true"]');
    const disabled = node.matches(':disabled') && !conditional;
    raw.push({ key, name: node.name, type, disabled, sectionId, readOnly: 'readOnly' in node && node.readOnly, value: node.value, checked, ...(values ? { values } : {}) });
    if (type === 'hidden') continue;
    if (['action', '_csrf', 'id'].includes(node.name) || !['text', 'textarea', 'select', 'checkbox', 'radio', 'number', 'url', 'email', 'date', 'datetime-local', 'time', 'month', 'week', 'range', 'color', 'tel', 'search'].includes(type)) { unsupported = '编辑器包含暂未兼容的控件，已暂停提交以保留原始上下文。'; continue; }
    const labelNode = node.id ? Array.from(form.querySelectorAll('label[for]')).find(label => label.getAttribute('for') === node.id) : undefined;
    const surroundingLabel = labelNode || node.closest('label');
    const labelCopy = surroundingLabel?.cloneNode(true) as HTMLElement | undefined;
    labelCopy?.querySelectorAll('input,select,textarea,button').forEach(child => child.remove());
    if (board) {
      const badge = labelCopy?.lastElementChild;
      if (badge?.matches('span') && /^\d+$/.test(clean(badge)) && clean(labelCopy) !== clean(badge)) badge.remove();
    }
    const label = (board && boardNames.get(node.value)) || clean(labelCopy) || node.getAttribute('aria-label') || node.getAttribute('placeholder') || node.name;
    const event = type === 'checkbox' && (Boolean(eventWrap) || /^参与(?:全站|「[^」]+」板块)活动/.test(label));
    const control: EditorControl = {
      key, name: node.name, label, type, value: ['checkbox', 'radio'].includes(type) ? checked : node instanceof HTMLSelectElement && node.multiple ? values || [] : node.value,
      ...(['checkbox', 'radio'].includes(type) ? { choiceValue: node.value, board, tag, event, sectionId } : {}),
      required: node.required, disabled, readOnly: 'readOnly' in node && node.readOnly,
      ...(node.getAttribute('placeholder') ? { placeholder: node.getAttribute('placeholder')! } : {}),
      ...('maxLength' in node && node.maxLength > 0 ? { maxLength: node.maxLength } : {}),
      ...(node instanceof HTMLInputElement ? { min: node.min, max: node.max, step: node.step, pattern: node.pattern } : {}),
      ...(node instanceof HTMLSelectElement ? { multiple: node.multiple, options: Array.from(node.options).map(option => ({ value: option.value, label: clean(option), disabled: option.disabled || Boolean(option.closest('optgroup[disabled]')) })) } : {}),
      ...(node.closest('[data-asset-key]') ? { asset: true } : {}), ...(node.matches('[data-bump-check]') ? { bump: true } : {}),
    };
    context.controls.push(control);
    if (node.matches('[name="content"]')) context.bodyKey = key;
    if (node.matches('input[name="title"]')) context.titleKey = key;
    if (node.matches('[name="visibility"]')) context.visibilityKey = key;
  }
  const mode = raw.find(field => field.name === 'action')?.value;
  const id = raw.find(field => field.name === 'id')?.value || '0';
  const secret: Secret = { csrf, raw, id, hasId: /^\d+$/.test(id) && raw.some(field => field.name === 'id' && !field.disabled), hasImageGroup: raw.some(field => field.name === 'img' && !field.disabled), busy: false, blocked: false };
  secrets.set(context, secret);
  if (mode === 'post' || mode === 'edit_post') context.mode = mode;
  else unsupported = '服务器未提供发帖或编辑操作类型。';
  if (!validToken(csrf)) unsupported = '编辑器校验已失效，请重新读取。';
  if (!context.bodyKey || context.controls.find(field => field.key === context.bodyKey)?.disabled || context.controls.find(field => field.key === context.bodyKey)?.readOnly) unsupported = '当前账号未获得正文编辑权限。';
  if (mode === 'edit_post' && !/^[1-9]\d*$/.test(id)) unsupported = '编辑帖子缺少原始帖子标识。';
  const query = new URL(forumUrl(sourcePath)).searchParams;
  const requestedId = query.get('id') || query.get('edit');
  if (requestedId && /^[1-9]\d*$/.test(requestedId) && (mode !== 'edit_post' || requestedId !== id)) {
    unsupported = '未读取到该帖的修改表单，请返回原帖重新进入编辑。';
  }
  const submit = form.querySelector<HTMLButtonElement>('[data-compose-submit]') ||
    form.querySelector<HTMLButtonElement>('button[type="submit"],button:not([type])');
  const bump = form.querySelector<HTMLElement>('[data-bump-box]');
  context.bumpAllowed = bump?.dataset.bumpServerAllowed === '1' || bump?.dataset.bumpReasonCode === 'private';
  context.bumpReason = bump?.dataset.bumpServerMsg || '当前帖子不支持重新顶帖。';
  for (const card of form.querySelectorAll<HTMLElement>('[data-editor-assets] [data-asset-key]')) {
    const key = card.dataset.assetKey, kind = card.dataset.assetKind;
    const footer = card.querySelector<HTMLInputElement>('input[type="checkbox"][name="footer_images[]"],input[type="checkbox"][name="footer_files[]"]');
    const remove = card.querySelector<HTMLInputElement>('input[type="checkbox"][name][data-asset-remove-on-save]');
    if (!assetKey(key) || (kind !== 'image' && kind !== 'txt' && kind !== 'zip') || (remove && remove.value !== key)) {
      // An unhandled attachment is not a reason to reject the post. Keep original
      // successful controls, but never send an invisible removal choice.
      context.preservedAssetCount = (context.preservedAssetCount || 0) + 1;
      for (const input of card.querySelectorAll<HTMLInputElement>('input[name],textarea[name],select[name]')) {
        const field = raw.find(item => item.key === 'field-' + nodes.indexOf(input));
        if (!field) continue;
        field.readOnly = true;
        if (input.matches('[data-asset-remove-on-save],[name="remove_images[]"],[name="remove_files[]"]')) field.disabled = true;
      }
      continue;
    }
    context.assets.push({ key, kind, label: clean(card.querySelector('span')) || (kind === 'image' ? '图片' : '附件'),
      url: mediaUrl(card.querySelector('img')?.getAttribute('src') || ''),
      canInsert: Boolean(card.querySelector('[data-asset-insert]:not(:disabled)')), canRemove: !card.querySelector('[data-asset-remove-on-save]') && Boolean(card.querySelector('[data-asset-remove]:not(:disabled)')),
      ...(footer ? { footerControl: `field-${nodes.indexOf(footer)}` } : {}), ...(remove ? { removeControl: `field-${nodes.indexOf(remove)}` } : {}),
    });
  }
  context.codeLanguages = Array.from(form.querySelectorAll<HTMLOptionElement>('[data-code-language] option:not(:disabled)')).map(option => ({ value: option.value, label: clean(option) }));
  context.uploads.textLimit = Math.max(1, Math.min(100, Number(form.dataset.textFileLimit) || 4));
  context.uploads.fileLimit = Math.max(1, Math.min(100, Number(form.dataset.fileLimit) || 10));
  context.uploads.maxFileBytes = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Number(form.dataset.fileMaxBytes) || 2147483648));
  context.reason = unsupported || (!submit || submit.matches(':disabled') ? submit?.getAttribute('title') || '当前账号没有发布权限。' : undefined);
  context.canPreview = !unsupported;
  context.canPublish = !context.reason;
  context.canDraft = !unsupported && mode === 'post' && raw.some(field => field.name === 'draft_revision');
  context.uploads.image = !unsupported && secret.hasId && secret.hasImageGroup && Boolean(form.querySelector('[data-file-image]:not(:disabled),[data-file-any]:not(:disabled)'));
  context.uploads.txt = !unsupported && secret.hasId && Boolean(form.querySelector('[data-file-txt]:not(:disabled),[data-file-any]:not(:disabled)'));
  context.uploads.zip = !unsupported && secret.hasId && Boolean(form.querySelector('[data-file-zip]:not(:disabled),[data-file-any]:not(:disabled)'));
  if (!context.uploads.zip) context.uploads.reason = '当前账号未开放大附件上传，或上传信息尚未完整加载。';
  return context;
}

export function initialEditorValues(context: EditorContext): EditorValues { return Object.fromEntries(context.controls.map(control => [control.key, Array.isArray(control.value) ? [...control.value] : control.value])); }
function getSecret(context: EditorContext): Secret { const secret = secrets.get(context); if (!secret || context.status !== 'ready') throw new EditorError(context.reason || '请重新读取编辑器。', context.status === 'login_required' ? 'login_required' : 'unavailable'); return secret; }
function resolved(control: RawControl, values: EditorValues): EditorValue { return control.type === 'hidden' || control.readOnly || values[control.key] === undefined ? ['checkbox', 'radio'].includes(control.type) ? control.checked : control.values ?? control.value : values[control.key]; }
export function editorValue(context: EditorContext, values: EditorValues, name: string): string { const control = context.controls.find(field => field.name === name); const value = control ? values[control.key] ?? control.value : ''; return typeof value === 'string' ? value : ''; }
export function editorBoard(context: EditorContext, values: EditorValues): string | undefined {
  return context.controls.find(field => field.board && (values[field.key] ?? field.value) === true)?.choiceValue;
}
export function editorBumpDisabled(context: EditorContext, values: EditorValues): boolean { return !context.bumpAllowed || editorValue(context, values, 'visibility') === 'author_only'; }

export function buildEditorData(context: EditorContext, values: EditorValues, action: 'preview' | 'draft' | 'publish', validate = true): FormData {
  const secret = getSecret(context);
  if (action === 'publish' && !context.canPublish || action === 'draft' && !context.canDraft || action === 'preview' && !context.canPreview) throw new EditorError(context.reason || '当前编辑器未提供此操作。');
  // Never mutate the draft for a pending removal. Preview and submit the same
  // copy, so a cancelled or rejected save leaves the original text recoverable.
  let body = editorValue(context, values, 'content');
  const omittedFooters = new Set<string>();
  for (const asset of context.assets) {
    if (!asset.removeControl || values[asset.removeControl] !== true) continue;
    const choice = context.controls.find(c => c.key === asset.removeControl);
    if (!choice || choice.disabled || choice.readOnly) continue;
    if (asset.footerControl) omittedFooters.add(asset.footerControl);
    body = withoutEditorAsset(body, asset);
  }
  if (editorLength(body) > 40_000) throw new EditorError('正文最多 40000 字，输入已保留。', 'invalid');
  if (validate && action === 'publish') {
    if (context.titleKey && !editorValue(context, values, 'title').trim()) throw new EditorError('请填写帖子标题。', 'invalid');
    if (!body.trim()) throw new EditorError('请填写帖子正文。', 'invalid');
  }
  const data = new FormData();
  const board = editorBoard(context, values);
  const bumpActive = !editorBumpDisabled(context, values) &&
    context.controls.some(control => control.bump && (values[control.key] ?? control.value) === true);
  for (const raw of secret.raw) {
    if (raw.sectionId && raw.sectionId !== board) continue;
    if (omittedFooters.has(raw.key) || (raw.name === 'bump_notify_watchers' && !bumpActive)) continue;
    const publicControl = context.controls.find(control => control.key === raw.key);
    if (raw.disabled && !publicControl?.bump || publicControl?.bump && editorBumpDisabled(context, values)) continue;
    const value = raw.key === context.bodyKey ? body : resolved(raw, values);
    if (['checkbox', 'radio'].includes(raw.type)) {
      if (validate && action === 'publish' && publicControl?.required && value !== true && (raw.type !== 'radio' || !secret.raw.some(candidate => candidate.name === raw.name && !candidate.disabled && resolved(candidate, values) === true))) throw new EditorError(`请勾选${publicControl.label}。`, 'invalid');
      if (value === true) data.append(raw.name, raw.value); continue;
    }
    let entries = Array.isArray(value) ? value : [String(value)];
    if (publicControl?.options) {
      if (entries.some(entry => !publicControl.options!.some(option => option.value === entry && (action !== 'publish' || !option.disabled)))) throw new EditorError(`请重新选择${publicControl.label}。`, 'invalid');
      entries = entries.filter(entry => publicControl.options!.some(option => option.value === entry && !option.disabled));
    }
    if (validate && action === 'publish' && publicControl && !publicControl.readOnly) {
      if (publicControl.required && !entries.some(entry => entry.trim())) throw new EditorError(`请填写${publicControl.label}。`, 'invalid');
      if (publicControl.maxLength && publicControl.name !== 'content' && entries.some(entry => entry.length > publicControl.maxLength!)) throw new EditorError(`${publicControl.label}超过长度限制。`, 'invalid');
    }
    for (const entry of entries) data.append(raw.name, entry);
  }
  if (validate && action === 'publish' && context.tagLimits) {
    const count = data.getAll('tags[]').length;
    if (count < 1 || count > 5) throw new EditorError('请为当前板块选择 1–5 个帖子标签。', 'invalid');
  }
  data.set('_csrf', secret.csrf); data.set('action', action === 'publish' ? context.mode : action);
  return data;
}

async function deadline<T>(signal: AbortSignal | undefined, ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let cancel!: () => void;
  const interrupted = new Promise<never>((_resolve, reject) => { cancel = () => { controller.abort(); reject(new DOMException('Aborted', 'AbortError')); }; });
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = window.setTimeout(cancel, ms);
  try { return await Promise.race([work(controller.signal), interrupted]); }
  finally { window.clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}

export async function loadEditorPage(path: string, signal?: AbortSignal): Promise<EditorContext> {
  const source = pathOnly(path);
  try { return await deadline(signal, 20_000, async requestSignal => {
    const response = await fetch(transport(source), { signal: requestSignal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'text/html' } });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw new EditorError('编辑信息读取失败，请稍后重试。', 'network');
    return parseEditorPage(await response.text(), source);
  }); } catch (failure) { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); if (failure instanceof EditorError) throw failure; throw new EditorError('读取编辑器超时或连接中断，请重试。', 'network'); }
}

function message(payload: Record<string, unknown>, secret: Secret, fallback: string): string { const value = typeof payload.error === 'string' ? payload.error : typeof payload.message === 'string' ? payload.message : fallback; return value.slice(0, 700).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').split(secret.csrf).join('••••'); }
async function send(context: EditorContext, data: FormData, signal: AbortSignal | undefined, timeout: number, write: boolean): Promise<Record<string, unknown>> {
  const secret = getSecret(context);
  if (secret.busy) throw new EditorError('请等待当前操作完成。', 'busy');
  if (write && secret.blocked) throw new EditorError('上次提交结果待确认，请先重新读取并核对服务器内容。输入已保留。', 'uncertain', true);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  secret.busy = true;
  try { return await deadline(signal, timeout, async requestSignal => {
    const response = await fetch(transport('/actions/community'), { method: 'POST', body: data, signal: requestSignal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
    let payload: Record<string, unknown> | undefined;
    try { payload = object(JSON.parse(await response.text())); } catch { /* Status below still identifies explicit server rejection. */ }
    if (!response.ok) {
      const uncertain = write && response.status >= 500;
      if (uncertain || [401, 403, 409].includes(response.status)) secret.blocked = true;
      throw new EditorError(message(payload || {}, secret, response.status === 429 ? '操作较频繁，请保留输入并稍后重试。' : response.status === 409 ? '服务器内容已变化，请保留输入并重新读取核对。' : '提交未完成，请核对内容后重试。'), uncertain ? 'uncertain' : response.status === 401 ? 'login_required' : response.status === 409 ? 'conflict' : 'unavailable', uncertain || [401, 403, 409].includes(response.status));
    }
    if (!payload) { if (write) secret.blocked = true; throw new EditorError(write ? '服务器未返回可确认的结果，请保留输入并先核对。' : '预览响应无效，请重试。', write ? 'uncertain' : 'network', write); }
    if (payload.error || payload.ok === false) throw new EditorError(message(payload, secret, '服务器未确认操作完成。'));
    return payload;
  }); } catch (failure) {
    if (failure instanceof EditorError) throw failure;
    if (write) secret.blocked = true;
    throw new EditorError(write ? '连接中断或超时，操作结果待确认。输入已保留，请先重新读取核对，勿重复提交。' : '预览连接中断或超时，请重试。', write ? 'uncertain' : 'network', write);
  } finally { secret.busy = false; }
}
function unconfirmed(context: EditorContext): never { getSecret(context).blocked = true; throw new EditorError('服务器响应缺少完成确认。请保留输入并重新读取核对，勿重复提交。', 'uncertain', true); }

export function sanitizeEditorPreview(html: string): string {
  const safe = DOMPurify.sanitize(html, { FORBID_TAGS: ['form', 'input', 'textarea', 'select', 'button', 'iframe', 'object', 'embed', 'script', 'style', 'video', 'audio'], FORBID_ATTR: ['style', 'srcset', 'autofocus'], ALLOW_DATA_ATTR: false });
  const doc = new DOMParser().parseFromString(safe, 'text/html');
  for (const anchor of doc.querySelectorAll('a')) { const value = anchor.getAttribute('href'); try { const url = new URL(value || '', FORUM_ORIGIN); if (!value || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error(); anchor.setAttribute('href', url.href); anchor.setAttribute('rel', 'noopener noreferrer'); anchor.removeAttribute('target'); } catch { anchor.removeAttribute('href'); } }
  for (const img of doc.querySelectorAll('img')) { const url = mediaUrl(img.getAttribute('src') || ''); if (url && img.getAttribute('src')) { img.src = url; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; } else img.remove(); }
  return doc.body.innerHTML;
}
export async function previewEditor(context: EditorContext, values: EditorValues, signal?: AbortSignal): Promise<string> { const result = await send(context, buildEditorData(context, values, 'preview'), signal, 8_000, false); if (typeof result.html !== 'string') throw new EditorError('服务器未返回预览正文，请重试。', 'network'); return sanitizeEditorPreview(result.html); }
export async function saveEditorDraft(context: EditorContext, values: EditorValues, signal?: AbortSignal): Promise<string> {
  const result = await send(context, buildEditorData(context, values, 'draft'), signal, 20_000, true);
  if (!['string', 'number'].includes(typeof result.revision) || !/^\d+$/.test(String(result.revision))) return unconfirmed(context);
  const revision = getSecret(context).raw.find(field => field.name === 'draft_revision'); if (!revision) return unconfirmed(context);
  revision.value = String(result.revision); return message(result, getSecret(context), '草稿已保存到服务器。');
}
export async function publishEditor(context: EditorContext, values: EditorValues, signal?: AbortSignal): Promise<{ location: string; message: string }> {
  const result = await send(context, buildEditorData(context, values, 'publish'), signal, 20_000, true);
  try { if (typeof result.location !== 'string') return unconfirmed(context); const url = new URL(forumUrl(result.location)); if (!['/msg', '/msg.php'].includes(url.pathname) || !/^[1-9]\d*$/.test(url.searchParams.get('id') || '')) return unconfirmed(context); getSecret(context).blocked = true; return { location: url.pathname + url.search + url.hash, message: message(result, getSecret(context), '发布已完成。') }; }
  catch (failure) { if (failure instanceof EditorError) throw failure; return unconfirmed(context); }
}

export function editorAssetToken(asset: EditorAsset, alignment: 'center' | 'left' | 'right' = 'center'): string { return asset.kind === 'image' ? `![图片](oo-image:${asset.key}){${alignment}}` : `[${asset.label.replace(/[\]\r\n]/g, '_').slice(0, 180)}](oo-file:${asset.key})`; }
function escapedAssetKey(key: string): string { return key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function imageReference(key: string) {
  return new RegExp(`(!\\[[^\\]\\n]*\\]\\(oo-image:${escapedAssetKey(key)}\\))(?:\\{(left|center|right)\\})?`, 'g');
}
export function editorImageAlignment(body: string, key: string): 'left' | 'center' | 'right' {
  const alignment = imageReference(key).exec(body)?.[2];
  return alignment === 'left' || alignment === 'right' ? alignment : 'center';
}
export function withoutEditorAsset(body: string, asset: EditorAsset): string {
  const pattern = asset.kind === 'image' ? imageReference(asset.key)
    : new RegExp(`\\[[^\\]\\n]*\\]\\(oo-file:${escapedAssetKey(asset.key)}\\)`, 'g');
  return body.replace(pattern, '');
}
export function alignEditorAsset(body: string, asset: EditorAsset, alignment: 'center' | 'left' | 'right'): string {
  return asset.kind === 'image' ? body.replace(imageReference(asset.key), `$1{${alignment}}`) : body;
}

export async function removeEditorAsset(context: EditorContext, values: EditorValues, asset: EditorAsset, signal?: AbortSignal): Promise<string> {
  if (!context.assets.includes(asset) || !asset.canRemove) throw new EditorError('此附件只可在发布时标记移除。');
  const data = buildEditorData(context, values, 'preview', false); data.set('action', 'editor_remove'); data.set('kind', asset.kind); data.set('key', asset.key);
  const result = await send(context, data, signal, 20_000, true);
  if (result.ok !== true && typeof result.message !== 'string') return unconfirmed(context);
  context.assets.splice(context.assets.indexOf(asset), 1);
  const removedKeys = [asset.footerControl, asset.removeControl].filter(Boolean);
  for (const key of removedKeys) {
    const rawIndex = getSecret(context).raw.findIndex(field => field.key === key); if (rawIndex >= 0) getSecret(context).raw.splice(rawIndex, 1);
    const controlIndex = context.controls.findIndex(field => field.key === key); if (controlIndex >= 0) context.controls.splice(controlIndex, 1);
  }
  if (asset.kind === 'image' && !context.assets.some(item => item.kind === 'image' && item.canRemove)) { const group = getSecret(context).raw.find(field => field.name === 'img'); if (group) group.value = '0'; }
  return message(result, getSecret(context), '草稿附件已移除。');
}

function appendRemovalFields(context: EditorContext, values: EditorValues, data: FormData) { const secret = getSecret(context); for (const asset of context.assets) if (asset.removeControl && values[asset.removeControl] === true) { const raw = secret.raw.find(field => field.key === asset.removeControl); if (raw && !raw.disabled) data.append(raw.name, raw.value); } }
export function canRetryEditorUpload(context: EditorContext, file: File): boolean { const secret = secrets.get(context); return Boolean(secret && !secret.busy && secret.retryFile === file); }
export async function cancelEditorUpload(context: EditorContext): Promise<void> { await secrets.get(context)?.transfer?.cancel(); }

async function uploadArchive(context: EditorContext, values: EditorValues, file: File, operation: string, signal?: AbortSignal, progress?: (state: EditorUploadProgress) => void): Promise<Record<string, unknown>> {
  const secret = getSecret(context);
  if (secret.busy) throw new EditorError('请等待当前操作完成。', 'busy');
  if (secret.blocked) throw new EditorError('上次操作结果待确认，请先核对。', 'uncertain', true);
  secret.busy = true;
  const controller = new AbortController();
  const externalAbort = () => controller.abort();
  if (signal?.aborted) controller.abort(); signal?.addEventListener('abort', externalAbort, { once: true });
  let cancellation: Promise<Record<string, unknown>> | undefined;
  let completed = 0;
  const emit = (phase: EditorUploadProgress['phase']) => progress?.({ loaded: completed, total: file.size, percent: phase === 'confirmed' ? 100 : Math.min(98, Math.round(completed / file.size * 98)), phase });
  async function control(phase: 'start' | 'sign_parts' | 'finish' | 'cancel', extra: Record<string, string> = {}) {
    return await deadline(phase === 'cancel' ? undefined : controller.signal, 20_000, async requestSignal => {
      const data = new FormData();
      for (const [name, value] of Object.entries({ action: 'b2_upload', _csrf: secret.csrf, phase, upload_operation: operation, id: secret.id, filename: file.name, size: String(file.size), ...extra })) data.set(name, value);
      appendRemovalFields(context, values, data);
      const response = await fetch(transport('/actions/zip-upload'), { method: 'POST', headers: { Accept: 'application/json' }, body: data, credentials: 'same-origin', cache: 'no-store', signal: requestSignal });
      let payload: Record<string, unknown> | undefined; try { payload = object(JSON.parse(await response.text())); } catch { /* The HTTP status still identifies explicit rejection. */ }
      if (!response.ok) { const reload = [401, 403, 409].includes(response.status) || response.status >= 500; if (reload) secret.blocked = true; throw new EditorError(message(payload || {}, secret, '附件上传请求未完成，请保留原文件后重试。'), response.status >= 500 ? 'uncertain' : response.status === 409 ? 'conflict' : response.status === 401 ? 'login_required' : 'unavailable', reload); }
      if (!payload) throw new EditorError('附件响应未确认，请保留原文件后重试核对。', 'uncertain', true);
      if (payload.error || payload.ok === false) throw new EditorError(message(payload, secret, '附件上传未完成。'));
      return payload;
    });
  }
  secret.transfer = { cancel: async () => { if (!cancellation) { emit('cancelling'); cancellation = control('cancel'); cancellation.catch(() => {}); controller.abort(); } try { await cancellation; } catch { /* The upload promise reports an uncertain cancellation. */ } } };
  try {
    const session = await control('start');
    if (assetKey(session.key)) return session;
    const partSize = Number(session.partSize), totalParts = session.totalParts === undefined ? Math.ceil(file.size / partSize) : Number(session.totalParts), uploaded = session.uploadedParts === undefined ? 0 : Number(session.uploadedParts);
    if (!Number.isSafeInteger(partSize) || partSize < 1 || partSize > 1073741824 || !Number.isSafeInteger(totalParts) || totalParts < 1 || totalParts > 10000 || totalParts !== Math.ceil(file.size / partSize) || !Number.isSafeInteger(uploaded) || uploaded < 0 || uploaded > totalParts) throw new EditorError('服务器分片信息不完整，请用原文件重试核对。', 'uncertain', true);
    const urls: Record<string, unknown> = { ...object(session.urls) };
    completed = Math.min(file.size, uploaded * partSize); emit(uploaded ? 'resuming' : 'uploading');
    // The forum rebuilds large/resumed manifests from storage listings.
    const etags: Record<string, string> | undefined = uploaded === 0 && totalParts <= 1000 ? {} : undefined;
    async function signedUrl(part: number, refresh = false): Promise<string> {
      if (refresh || typeof urls[String(part)] !== 'string') { const signed = await control('sign_parts', { from: String(part) }); Object.assign(urls, object(signed.urls)); }
      const value = urls[String(part)];
      try { if (typeof value !== 'string') throw new Error(); const url = new URL(value, FORUM_ORIGIN); if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 16000) throw new Error(); return url.href; }
      catch { throw new EditorError('未取得有效的分片上传地址，请用原文件重试。', 'uncertain', true); }
    }
    async function pause(ms: number) { await deadline(controller.signal, ms + 1000, requestSignal => new Promise<void>((resolve, reject) => { const timer = window.setTimeout(() => { requestSignal.removeEventListener('abort', stop); resolve(); }, ms); const stop = () => { window.clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }; requestSignal.addEventListener('abort', stop, { once: true }); })); }
    for (let part = uploaded + 1; part <= totalParts; part++) {
      const start = (part - 1) * partSize, blob = file.slice(start, Math.min(file.size, start + partSize));
      let done = false, previousStatus = 0;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const url = await signedUrl(part, attempt > 0 && previousStatus === 403);
        try {
          const result = await deadline(controller.signal, 180_000, async requestSignal => {
            const response = await fetch(url, { method: 'PUT', body: blob, credentials: 'omit', mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', signal: requestSignal });
            const raw = await response.text();
            if (!response.ok) { const failure = new Error(`分片上传失败（${response.status}）。`) as Error & { status: number }; failure.status = response.status; throw failure; }
            let etag = response.headers.get('etag') || ''; try { const payload = object(JSON.parse(raw)); if (typeof payload?.etag === 'string') etag = payload.etag; } catch { /* Direct storage may return an empty body. */ }
            return etag.length <= 1024 ? etag : '';
          });
          if (result && etags) etags[String(part)] = result;
          completed = Math.min(file.size, start + blob.size); emit('uploading'); done = true; break;
        } catch (failure) {
          if (controller.signal.aborted) throw failure;
          previousStatus = Number((failure as { status?: number }).status) || 0;
          const retryable = previousStatus === 0 || [403, 429].includes(previousStatus) || previousStatus >= 500;
          if (!retryable || attempt === 3) throw new EditorError('分片上传尚未完成，请保留原文件并重试核对。', 'uncertain', true);
          emit('retrying'); await pause([1000, 2500, 5000][attempt]);
        }
      }
      if (!done) throw new EditorError('分片上传未确认，请重试原文件。', 'uncertain', true);
    }
    emit('finishing');
    return await control('finish', etags && Object.keys(etags).length === totalParts ? { etags: JSON.stringify(etags) } : {});
  } catch (failure) {
    if (cancellation) {
      try { const outcome = await cancellation; if (assetKey(outcome.key)) return outcome; if (outcome.cancelled === true) { operations.delete(file); secret.blocked = false; secret.retryFile = undefined; throw new EditorError('附件上传已取消。', 'cancelled'); } }
      catch (cancelFailure) { if (cancelFailure instanceof EditorError && cancelFailure.code === 'cancelled') throw cancelFailure; }
      throw new EditorError('取消结果未确认，请用原文件重试核对。', 'uncertain', true);
    }
    if (failure instanceof EditorError) throw failure;
    throw new EditorError('附件上传连接中断或超时，请用原文件重试核对。', 'uncertain', true);
  } finally { secret.busy = false; secret.transfer = undefined; signal?.removeEventListener('abort', externalAbort); }
}

export async function uploadEditorFile(context: EditorContext, values: EditorValues, file: File, kind: 'image' | 'txt' | 'zip', signal?: AbortSignal, progress?: (state: EditorUploadProgress) => void): Promise<EditorAsset> {
  const secret = getSecret(context);
  if (secret.busy) throw new EditorError('请等待当前操作完成。', 'busy');
  if (!context.uploads[kind] || !secret.hasId || kind === 'image' && !secret.hasImageGroup) throw new EditorError('当前表单未提供此类上传所需的完整上下文。');
  if (file.size < 1 || kind === 'image' && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) || kind === 'txt' && (!/\.(txt|md)$/i.test(file.name) || file.size > 262144) || kind === 'zip' && file.size > context.uploads.maxFileBytes) throw new EditorError(kind === 'image' ? '图片须为 JPEG、PNG 或 WebP，大小不超过 15 MiB。' : kind === 'txt' ? '文本附件须为 TXT 或 MD，大小不超过 256 KiB。' : `附件大小须为 1 字节至 ${(context.uploads.maxFileBytes / 1073741824).toFixed(2)} GiB。`, 'invalid');
  const count = context.assets.filter(asset => asset.kind === kind && !(asset.removeControl && values[asset.removeControl] === true)).length;
  if (count >= (kind === 'image' ? 25 : kind === 'txt' ? context.uploads.textLimit : context.uploads.fileLimit)) throw new EditorError('当前帖子此类附件数量已达上限。', 'invalid');
  let operation = operations.get(file); if (!operation) { operation = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''); operations.set(file, operation); }
  if (secret.blocked && secret.retryFile === file) { secret.blocked = false; secret.retryFile = undefined; }
  let result: Record<string, unknown>;
  try {
    if (kind === 'zip') result = await uploadArchive(context, values, file, operation, signal, progress);
    else {
      const controller = new AbortController(), abort = () => controller.abort();
      if (signal?.aborted) controller.abort(); signal?.addEventListener('abort', abort, { once: true });
      secret.transfer = { cancel: async () => { progress?.({ loaded: 0, total: file.size, phase: 'cancelling' }); controller.abort(); } };
      const data = new FormData(); data.set('action', 'editor_upload'); data.set('_csrf', secret.csrf); data.set('id', secret.id); data.set('kind', kind); data.set('file', file); data.set('upload_operation', operation); appendRemovalFields(context, values, data);
      try { progress?.({ loaded: 0, total: file.size, phase: 'uploading' }); result = await send(context, data, controller.signal, 180_000, true); }
      finally { secret.transfer = undefined; signal?.removeEventListener('abort', abort); }
    }
  } catch (failure) { if (failure instanceof EditorError && failure.code === 'uncertain') { secret.retryFile = file; secret.blocked = true; } throw failure; }
  if (result.kind !== kind || !assetKey(result.key)) { secret.retryFile = file; return unconfirmed(context); }
  const url = kind === 'image' && typeof result.url === 'string' ? mediaUrl(result.url) : undefined;
  if (kind === 'image' && (!url || !/^\d+$/.test(String(result.group))) || kind !== 'image' && (typeof result.file_name !== 'string' || typeof result.byte_size !== 'number' || result.byte_size < 1)) { secret.retryFile = file; return unconfirmed(context); }
  const existing = context.assets.find(asset => asset.key === result.key); if (existing) return existing;
  if (kind === 'image') secret.raw.find(field => field.name === 'img')!.value = String(result.group);
  const footerKey = `upload-footer-${String(result.key)}`;
  const footer: EditorControl = { key: footerKey, name: kind === 'image' ? 'footer_images[]' : 'footer_files[]', label: '附在帖末', type: 'checkbox', value: false, required: false, disabled: false, readOnly: false, asset: true };
  context.controls.push(footer); secret.raw.push({ key: footerKey, name: footer.name, type: 'checkbox', value: String(result.key), checked: false, disabled: false, readOnly: false });
  const asset: EditorAsset = { key: String(result.key), kind, label: kind === 'image' ? file.name : String(result.file_name), ...(url ? { url } : {}), canInsert: true, canRemove: true, footerControl: footerKey };
  context.assets.push(asset); progress?.({ loaded: file.size, total: file.size, percent: 100, phase: 'confirmed' }); return asset;
}

export async function importEditorText(file: File): Promise<string> { if (file.size < 1 || file.size > 262144 || !/\.(txt|md)$/i.test(file.name)) throw new EditorError('导入文件须为 TXT 或 MD，大小不超过 256 KiB。', 'invalid'); const buffer = await file.arrayBuffer(); let value: string; try { value = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { throw new EditorError('文件须使用 UTF-8 编码。', 'invalid'); } if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(value)) throw new EditorError('文件包含非文本控制字符。', 'invalid'); return value; }

export type EditorFormat = 'bold' | 'italic' | 'strike' | 'heading' | 'list' | 'olist' | 'quote' | 'table' | 'inline' | 'code' | 'link' | 'indent' | 'outdent' | 'proseIndent' | 'paragraph';
export interface EditorSelection { value: string; start: number; end: number }
// Link controls edit the whole destination even if the cursor is in its label.
// The displayed range is kept separate from the textarea's live selection.
export function editorLinkTarget(value: string, start: number, end: number) {
  const raw = { start, end, label: value.slice(start, end), url: '' };
  for (const match of value.matchAll(/(!?)\[([^\]\n]{1,200})\]\((https?:\/\/[^\s<>()]{1,1600})\)/gi)) {
    const finish = match.index + match[0].length;
    if (match.index <= start && end <= finish) {
      return match[1] ? raw : { start: match.index, end: finish, label: match[2], url: match[3] };
    }
  }
  for (const match of value.matchAll(/https?:\/\/[^\s<>\x60\[\]]+/gi)) {
    if (match.index > start || match.index + match[0].length < end) continue;
    let url = match[0].replace(/[.,;:!?，。；：！？、]+$/u, '');
    const unmatched = url.split(')').length - url.split('(').length;
    const trim = Math.min(unmatched, url.match(/\)+$/)?.[0].length || 0);
    if (trim > 0) url = url.slice(0, -trim);
    if (end <= match.index + url.length) return { start: match.index, end: match.index + url.length, label: '', url };
  }
  return raw;
}

function proseLine(text: string, caret: number) {
  const start = text.slice(0, caret).lastIndexOf('\n') + 1;
  const line = text.slice(start).split('\n', 1)[0];
  const leading = line.match(/^[ \t\u00a0\u3000]*/)![0];
  let fence = 0;
  for (const [, ticks, language] of text.slice(0, start).matchAll(/^(\x60{3,})([\w+.#-]{0,40})[ \t]*$/gm)) {
    if (!fence) fence = ticks.length;
    else if (!language && ticks.length >= fence) fence = 0;
  }
  if (fence || /^(?:\x60{3,}|#{1,6}\s|[-*+]\s|\d+\.\s|>|\||---$|!\[)/.test(line.slice(leading.length))) {
    throw new EditorError('缩进两格仅适用于普通正文。', 'invalid');
  }
  return { start, end: start + leading.length };
}

export function formatEditorText(value: string, start: number, end: number, format: EditorFormat, options: { url?: string; label?: string; language?: string; text?: string } = {}): EditorSelection {
  start = Math.max(0, Math.min(value.length, start)); end = Math.max(start, Math.min(value.length, end));
  const selected = value.slice(start, end); let replacement = '', inner = 0, length: number | undefined;
  if (options.text !== undefined) replacement = options.text;
  else if (['bold', 'italic', 'strike', 'inline'].includes(format)) { const token = format === 'bold' ? '**' : format === 'italic' ? '*' : format === 'strike' ? '~~' : '`'; const text = selected || '文字'; replacement = token + text + token; inner = token.length; length = text.length; }
  else if (format === 'link') { const url = options.url?.trim() || '', label = options.label?.trim() || ''; try { const parsed = new URL(url); if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || /[\s<>`\[\]]/.test(url) || url.length > 1600 || /[\]\r\n]/.test(label) || label.length > 200) throw new Error(); } catch { throw new EditorError('请输入完整 http:// 或 https:// 链接；显示文字最多 200 字。', 'invalid'); } const address = url.replace(/\(/g, '%28').replace(/\)/g, '%29'); replacement = label && label !== url ? `[${label}](${address})` : address; }
  else if (format === 'code') { const code = selected || '在这里粘贴代码'; const language = options.language || ''; if (!/^[a-zA-Z0-9_+#.-]{0,40}$/.test(language)) throw new EditorError('代码语言无效。', 'invalid'); const fence = '`'.repeat(Math.max(3, ...(code.match(/`+/g) || []).map(run => run.length + 1))); replacement = `${fence}${language}\n${code}\n${fence}`; }
  else if (format === 'table') replacement = '| 列1 | 列2 |\n| --- | --- |\n| 内容 | 内容 |';
  else if (format === 'paragraph') {
    let before = start, after = start;
    while (value[before - 1] === '\n') before--;
    while (value[after] === '\n') after++;
    replacement = '\n'.repeat(Math.max(0, 2 - (after - before)));
    inner = replacement.length;
    length = Math.max(0, end - after);
    start = end = after;
  } else if (format === 'proseIndent') {
    // Unlike Tab in source code, the mobile prose control uses two full-width spaces.
    const line = proseLine(value, start);
    replacement = '\u3000\u3000';
    inner = replacement.length + Math.max(0, start - line.end);
    length = Math.max(0, end - Math.max(start, line.end));
    start = line.start;
    end = line.end;
  }
  else if (format === 'indent' || format === 'outdent') { start = value.lastIndexOf('\n', start - 1) + 1; const lineEnd = value.indexOf('\n', end); end = lineEnd < 0 ? value.length : lineEnd; replacement = value.slice(start, end).split('\n').map(line => format === 'indent' ? '  ' + line : line.replace(/^(?: {1,2}|\t)/, '')).join('\n'); }
  else { const source = selected || (format === 'heading' ? '小标题' : format === 'quote' ? '引用内容' : '列表内容'); replacement = source.split('\n').map((line, index) => (format === 'heading' ? '## ' : format === 'list' ? '- ' : format === 'olist' ? `${index + 1}. ` : '> ') + line).join('\n'); }
  if (['heading', 'list', 'olist', 'quote', 'table', 'code'].includes(format) && options.text === undefined) { replacement = (start > 0 && value[start - 1] !== '\n' ? '\n\n' : '') + replacement + (end < value.length && value[end] !== '\n' ? '\n\n' : ''); }
  const updated = value.slice(0, start) + replacement + value.slice(end);
  if (editorLength(updated) > 40_000) throw new EditorError('正文最多 40000 字，当前输入已保留。', 'invalid');
  return { value: updated, start: start + (length === undefined ? replacement.length : inner), end: start + (length === undefined ? replacement.length : inner + length) };
}

export const editorColors = { default: '默认', red: '红色', amber: '琥珀色', green: '绿色', blue: '蓝色', purple: '紫色' } as const;
export const editorSizes = { small: '小号', normal: '标准', large: '大号', xlarge: '特大' } as const;
export type EditorStyle = { color: keyof typeof editorColors } | { size: keyof typeof editorSizes } | 'clear';

// Forum font markup is line-scoped. Pair only balanced tags and keep code literal.
// Cutting a styled run into separate ranges lets callers change one property
// without losing the other, including when a selection spans multiple lines.
export function styleEditorText(value: string, start: number, end: number, style: EditorStyle): EditorSelection {
  type Tag = { start: number; end: number; kind: string; token: string };
  let offset = 0, fence = 0, output = '', first = -1, last = -1;
  for (const line of value.split('\n')) {
    const base = offset;
    offset += line.length + 1;
    if (base) output += '\n';
    const block = line.match(/^(\x60{3,})([^\x60]*)$/);
    const protectedLine = fence > 0 || !!block;
    if (block && !fence) fence = block[1].length;
    else if (block && block[1].length >= fence && !block[2].trim()) fence = 0;
    if (protectedLine || base > end || base + line.length < start) { output += line; continue; }
    const tags = new Map<number, Tag>(), stack: Tag[] = [];
    const code = new Map<number, number>();
    for (const m of line.matchAll(/\x60[^\x60]*\x60|\[(?:color=(default|red|amber|green|blue|purple)|size=(small|normal|large|xlarge)|\/(size|color))\]/g)) {
      const a = m.index + base, b = a + m[0].length;
      if (m[0].charCodeAt(0) === 96) { code.set(a, b); continue; }
      const tag = { start: a, end: b, kind: m[3] || (m[1] ? 'color' : 'size'), token: m[1] || m[2] || '' };
      if (!m[3]) stack.push(tag);
      else if (stack.at(-1)?.kind === tag.kind) {
        const open = stack.pop()!;
        tags.set(open.start, open); tags.set(a, tag);
        if (start === end && start >= open.end && start <= a && (style === 'clear' || tag.kind in style)) {
          start = open.end; end = a;
        }
      }
    }
    if (start === end) { output += line; continue; }
    const history: {color: string;size: string}[] = [];
    let props = {color:'default', size:'normal'};
    let i = base;
    while (i < base + line.length) {
      const tag = tags.get(i);
      if (tag) {
        if (tag.token) { history.push(props); props = { ...props, [tag.kind]: tag.token }; }
        else props = history.pop()!;
        i = tag.end;
        continue;
      }
      const literal = code.get(i);
      const a = i;
      if (literal) i = literal;
      else {
        i++;
        while (i < base + line.length && i !== start && i !== end && !tags.has(i) && !code.has(i)) i++;
      }
      const selected = !literal && a >= start && i <= end;
      const applied = !selected ? props : style === 'clear' ? {color:'default',size:'normal'} : {...props,...style};
      const begin = output.length;
      let part = line.slice(a - base, i - base);
      if (applied.color !== 'default') part = '[color=' + applied.color + ']' + part + '[/color]';
      if (applied.size !== 'normal') part = '[size=' + applied.size + ']' + part + '[/size]';
      output += part;
      if (selected) { if (first < 0) first = begin; last = output.length; }
    }
  }
  if (first < 0) throw new EditorError('请先选中普通正文，或将光标放入已有样式的文字。', 'invalid');
  if (editorLength(output) > 40000) throw new EditorError('正文最多 40000 字，当前输入已保留。', 'invalid');
  return { value: output, start: first, end: last };
}
