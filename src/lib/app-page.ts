import { setupHeader, securityItem, type AccountIdentity, type SecurityItem } from './setup-ui';
import { noticeSubmitLabel, parseExtraPageControl, type ExtraPageControl } from './extra-page-controls';
import { inboxReadToken, noticeRowTarget, parseInboxRowState, type MessageInbox } from './messages';
import { parseFootprints, type FootprintNode } from './footprints';
import { parseWardrobe, type WardrobeData } from './wardrobe';
import { calendarCells, checkinSummary, growthProgress, growthValue, type CheckinSummary, type CalendarCell } from './checkin';
import { growthTimeline, type GrowthEntry } from './growth-timeline';
import DOMPurify from 'dompurify';
import { FORUM_ORIGIN, forumUrl } from './native';
import { feedSummary } from './forum';
import { parseZipUnlockContexts, type ZipUnlockContext } from './coins';

export interface AppRun { text: string; href?: string; external?: boolean; strong?: boolean; code?: boolean }
export interface AppNavigationItem { label: string; value?: string; href?: string; current?: boolean; disabled?: boolean; direction?: 'previous' | 'next' }
export interface AppTopicCard {
  title: string; href: string; summary?: string; author?: string; authorHref?: string; avatar?: string; level?: string;
  time?: string; timeDetail?: string; cover?: string;
  tags: Array<{ label: string; href?: string }>;
  badges: Array<{ label: string; detail?: string }>;
  metrics: Array<{ label: string; value: string; detail: string; kind: 'coins' | 'views' | 'likes' | 'replies' | 'other' }>;
  latestReply?: { text: string; detail?: string };
}
export type AppPageNode =
  | { key: string; kind: 'extra-control'; control: ExtraPageControl }
  | { key: string; kind: 'identity-card'; identity: AccountIdentity; anchor?: string }
  | { key: string; kind: 'security-row'; item: SecurityItem; children: AppPageNode[]; anchor?: string }
  | ({ key: string } & FootprintNode)
  | { key: string; kind: 'guide-section'; title: string; anchor: string; children: AppPageNode[] }
  | { key: string; kind: 'feedback-card'; anchor: string; badge?: string; staff: boolean; author?: string; profile?: string;
      time?: string; votes?: string; voteLogin?: string; children: AppPageNode[] }
  | { key: string; kind: 'wardrobe'; data: WardrobeData }
  | { key: string; kind: 'back'; label: string }
  | { key: string; kind: 'member-id'; uid: string; name?: string; level?: string }
  | { key: string; kind: 'text' | 'heading'; runs: AppRun[]; level?: number; anchor?: string }
  | { key: string; kind: 'image'; src: string; alt: string; small?: boolean }
  | { key: string; kind: 'link'; label: string; href: string; external?: boolean; download?: boolean; filename?: string }
  | { key: string; kind: 'group' | 'list' | 'details'; feedbackReply?: { id: string; author: string; role?: string; op: boolean }; label?: string; children: AppPageNode[]; anchor?: string; message?: { messageId?: string; caseUpdate?: boolean; unread: boolean; time?: string; unreadLabel?: string; href?: string; detail?: boolean } }
  | { key: string; kind: 'growth-timeline'; entries: GrowthEntry[] }
  | { key: string; kind: 'tabs'; label?: string; tabs: Array<{ label: string; selected?: boolean; disabled?: boolean; children: AppPageNode[] }> }
  | { key: string; kind: 'rank-entry'; position: string; name: string; href: string; avatar?: string; badges: string[]; score: string; children: AppPageNode[] }
  | { key: string; kind: 'event-entry'; position: string; prize?: string; title: string; href?: string; excerpt?: string; author?: { name: string; href: string; avatar?: string }; metrics: Array<{ label: string; value: string }>; children: AppPageNode[] }
  | { key: string; kind: 'event-overview'; status: string; scope: string; dates: string; children: AppPageNode[] }
  | { key: string; kind: 'table'; rows: AppRun[][][] }
  | { key: string; kind: 'form'; formKey: string; readReceiptFor?: string }
  | { key: string; kind: 'discussion'; label: string; discussionKey: string }
  | { key: string; kind: 'calendar'; label: string; calendarKey: string; disabled?: boolean; inline?: boolean }
  | { key: string; kind: 'calendar-panel'; initial?: string; children: AppPageNode[] }
  | { key: string; kind: 'calendar-grid'; cells: CalendarCell[] }
  | { key: string; kind: 'calendar-nav'; children: AppPageNode[] }
  | { key: string; kind: 'checkin'; summary: CheckinSummary; children: AppPageNode[] }
  | { key: string; kind: 'growth-value'; label: string; value: string; meter?: { value: number; max: number } }
  | { key: string; kind: 'zip'; label: string; context: ZipUnlockContext }
  | { key: string; kind: 'member-row'; href: string; name: string; avatar?: string; badges: string[]; bio?: string; time?: string; anchor?: string; children: AppPageNode[] }
  | { key: string; kind: 'profile'; name: string; level?: string; avatar?: string; meta: AppRun[][]; bio: AppRun[]; children: AppPageNode[] }
  | { key: string; kind: 'topic-card'; topic: AppTopicCard; children: AppPageNode[] }
  | { key: string; kind: 'metric-list'; entries: Array<{ metric: AppTopicCard['metrics'][number]; children: AppPageNode[] }>; children: AppPageNode[] }
  | { key: string; kind: 'reply-card'; title: string; href: string; excerpt: string; excerptHref?: string; badge?: string; time?: string; timeDetail?: string; children: AppPageNode[] }
  | { key: string; kind: 'navigation'; variant: 'statistics' | 'profile-tabs' | 'pagination' | 'event-sorts' | 'event-scope' | SectionKind; label: string; items: AppNavigationItem[]; children: AppPageNode[] }
  | { key: string; kind: 'unavailable'; label: string; reason: string };
export interface AppPageField {
  name: string; label: string; type: string; initial: string | boolean | string[];
  required: boolean; disabled: boolean; readOnly: boolean; placeholder?: string; help?: string;
  minLength?: number; maxLength?: number; min?: string; max?: string; step?: string; pattern?: string;
  options?: Array<{ value: string; label: string; disabled: boolean }>; multiple?: boolean; accept?: string;
}
export interface AppPageForm { key: string; title: string; fields: AppPageField[]; buttons: Array<{ key: string; label: string; disabled: boolean; reason?: string; confirmation?: string }>; captcha?: { src: string; label: string }; reason?: string }
export interface AppPageData { emptyCases?: boolean; status: 'ready' | 'login_required' | 'unsupported'; sourcePath: string; title: string; nodes: AppPageNode[]; forms: AppPageForm[]; issues: string[] }
export type AppPageValues = Record<string, string | boolean | string[] | File[]>;
export interface AppPageDiscussion { nodes: AppPageNode[]; forms: AppPageForm[]; composerKey?: string }
export type AppPageSubmitResult = { kind: 'navigate'; location: string } | { kind: 'authorize'; location: string } | { kind: 'confirmed'; message: string; location?: string; details?: string[] } | { kind: 'page'; page: AppPageData; message: string; error: boolean; confirmed: boolean };
export class AppPageError extends Error {
  readonly code: 'unsupported' | 'invalid_input' | 'login_required' | 'busy' | 'uncertain' | 'network' | 'expired' | 'rate_limited';
  readonly requiresReload: boolean; readonly retryAfter?: number;
  constructor(message: string, code: AppPageError['code'] = 'unsupported', requiresReload = false, retryAfter?: number) { super(message); this.name = 'AppPageError'; this.code = code; this.requiresReload = requiresReload; this.retryAfter = retryAfter; }
}
interface Entry { name: string; value: string }
type Protocol = 'get' | 'wardrobe' | 'community' | 'settings' | 'html' | 'checkout' | 'github' | 'github-unlink' | 'daily-checkin' | 'daily-makeup' | 'feedback-create' | 'feedback-vote' | 'feedback-delete' | 'feedback-reply' | 'feedback-reply-delete' | 'feedback-status' | 'unsupported';
interface Descriptor { protocol: Protocol; endpoint: string; entries: Entry[]; fields: AppPageField[]; buttons: Record<string, { name?: string; value?: string; confirmation?: string; disabled?: boolean; reason?: string }>; csrfOverride: boolean; checkedValues: Record<string, string>; captchaRefresh?: string }
interface PageSecret { noticeInbox?: MessageInbox; csrf: string; forms: Map<string, Descriptor>; discussions: Map<string, { itemId: string; loggedIn: boolean }>; calendars: Map<string, string>; busy: boolean; stale: Set<string>; retryAt: number; sequence: number }
const secrets = new WeakMap<AppPageData, PageSecret>();
// Keep the request context out of the page model, its serialization and history.
export function appPageNoticeInbox(page: AppPageData): MessageInbox | undefined {
  return secrets.get(page)?.noticeInbox;
}
const text = (node: Node | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const csrfValid = (value: string | undefined) => Boolean(value && value.length >= 8 && value.length <= 4096 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]'));
const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const positiveId = (value: string | undefined) => Boolean(value && /^[1-9]\d*$/.test(value));

export function appPagePath(path: string): string {
  const url = new URL(forumUrl(path));
  if (!['/', '/events', '/about', '/account', '/user', '/wardrobe', '/appeal', '/attachment', '/governance', '/github', '/setup', '/msg', '/register', '/notice'].includes(url.pathname)) throw new AppPageError('此入口尚未提供可识别的 App 页面数据。');
  return url.pathname + url.search + url.hash;
}
function href(value: string | null | undefined, base: string): { href: string; external: boolean } | undefined {
  if (!value) return undefined;
  try { const url = new URL(value, new URL(base, FORUM_ORIGIN)); if (url.protocol !== 'https:' || url.username || url.password) return undefined; if (url.origin === FORUM_ORIGIN && url.pathname.startsWith('/actions/')) return undefined; return { href: url.origin === FORUM_ORIGIN ? url.pathname + url.search + url.hash : url.href, external: url.origin !== FORUM_ORIGIN }; } catch { return undefined; }
}
function endpoint(value: string, base: string): string { const url = new URL(forumUrl(new URL(value, new URL(base, FORUM_ORIGIN)).href)); return url.pathname + url.search; }
function requestPath(value: string): string { const url = new URL(forumUrl(value)); return (import.meta.env.DEV ? '/forum' : '') + url.pathname + url.search; }
function collect(form: HTMLFormElement): Entry[] {
  const entries: Entry[] = [];
  for (const control of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[name],textarea[name],select[name]')) {
    if (control.matches(':disabled')) continue;
    if (control instanceof HTMLInputElement && (['file', 'submit', 'button', 'reset', 'image'].includes(control.type) || (['checkbox', 'radio'].includes(control.type) && !control.checked))) continue;
    if (control instanceof HTMLSelectElement) { for (const option of control.selectedOptions) if (!option.disabled) entries.push({ name: control.name, value: option.value }); }
    else entries.push({ name: control.name, value: control.value });
  }
  return entries;
}
function set(entries: Entry[], name: string, value: string) { for (let i = entries.length - 1; i >= 0; i--) if (entries[i].name === name) entries.splice(i, 1); entries.push({ name, value }); }
const value = (entries: Entry[], name: string) => entries.find((field) => field.name === name)?.value;
function runs(node: Node, base: string, flags: Partial<AppRun> = {}): AppRun[] {
  if (node.nodeType === 3) return node.textContent ? [{ text: node.textContent, ...flags }] : [];
  if (!(node instanceof Element) || node.matches('script,style,noscript,svg,button,input,select,textarea,[hidden],[aria-hidden="true"]')) return [];
  if (node.tagName === 'BR') return [{ text: '\n', ...flags }];
  const link = node.tagName === 'A' ? href(node.getAttribute('href'), base) : undefined;
  const next = { ...flags, ...(link || {}), ...(node.matches('strong,b') ? { strong: true } : {}), ...(node.tagName === 'CODE' ? { code: true } : {}) };
  return Array.from(node.childNodes).flatMap((child) => runs(child, base, next));
}
function label(control: Element, form: HTMLFormElement): string {
  const explicit = control.id ? Array.from(form.querySelectorAll('label[for]')).find((item) => item.getAttribute('for') === control.id) : null;
  const labelText = (node: Element | null | undefined) => {
    const copy = node?.cloneNode(true) as Element | undefined;
    copy?.querySelectorAll('select,textarea,input,button').forEach(child => child.remove());
    return text(copy);
  };
  return labelText(explicit) || control.getAttribute('aria-label') || labelText(control.closest('label')) || control.getAttribute('placeholder') || control.getAttribute('name') || '填写内容';
}
function controls(form: HTMLFormElement): AppPageField[] {
  const parsed = Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[name],textarea[name],select[name]')).filter(control => !(
    form.matches('form[data-settings-form]') && control.matches('input.o-visually-hidden[name="account_uid"]')
  )).filter((control) => !(control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image'].includes(control.type))).map((control) => {
    const type = control instanceof HTMLTextAreaElement ? 'textarea' : control instanceof HTMLSelectElement ? 'select' : control.type;
    const options = control instanceof HTMLSelectElement ? Array.from(control.options).map((option) => ({ value: option.value, label: text(option), disabled: option.disabled || !!option.closest('optgroup[disabled]') })) : undefined;
    const initial = control instanceof HTMLSelectElement && control.multiple ? Array.from(control.selectedOptions).map((option) => option.value) : control instanceof HTMLInputElement && ['checkbox', 'radio'].includes(control.type) ? control.checked : type === 'password' || type === 'file' ? '' : control.value;
    const help = control.getAttribute('aria-describedby')?.split(/\s+/).map((id) => text(form.ownerDocument.getElementById(id))).filter(Boolean).join(' ');
    return { name: control.name, label: label(control, form), type, initial, required: control.required, disabled: control.matches(':disabled'), readOnly: 'readOnly' in control && control.readOnly, placeholder: control.getAttribute('placeholder') || undefined, help: help || undefined,
      minLength: 'minLength' in control && control.minLength > 0 ? control.minLength : undefined, maxLength: 'maxLength' in control && control.maxLength > 0 ? control.maxLength : undefined,
      min: control.getAttribute('min') || undefined, max: control.getAttribute('max') || undefined, step: control.getAttribute('step') || undefined, pattern: control.getAttribute('pattern') || undefined,
      ...(options ? { options } : {}), ...(control instanceof HTMLSelectElement || control instanceof HTMLInputElement ? { multiple: control.multiple } : {}), ...(control instanceof HTMLInputElement && control.type === 'file' ? { accept: control.accept } : {}) };
  });
  const grouped: AppPageField[] = [], done = new Set<string>();
  for (const field of parsed) {
    if (done.has(field.name)) continue;
    const peers = parsed.filter((candidate) => candidate.name === field.name);
    if (peers.length > 1 && peers.every((peer) => peer.type === 'radio' || peer.type === 'checkbox')) {
      const originals = Array.from(form.querySelectorAll<HTMLInputElement>('input[name]')).filter((input) => input.name === field.name);
      const multiple = peers[0].type === 'checkbox';
      grouped.push({ ...field, type: 'select', multiple, initial: multiple ? originals.filter((input) => input.checked).map((input) => input.value) : originals.find((input) => input.checked)?.value || '', required: peers.some((peer) => peer.required), disabled: peers.every((peer) => peer.disabled), options: originals.map((input) => ({ value: input.value, label: label(input, form), disabled: input.matches(':disabled') })) });
    } else grouped.push(field);
    done.add(field.name);
  }
  return grouped;
}
function register(page: AppPageData, secret: PageSecret, form: HTMLFormElement, forced?: { protocol: Protocol; entries: Entry[]; title?: string }): AppPageForm {
  const key = `form-${secret.sequence++}`;
  const entries = collect(form), fields = controls(form);
  let target = page.sourcePath.split('#')[0], protocol: Protocol = 'unsupported', reason: string | undefined;
  try { target = endpoint(form.getAttribute('action') || page.sourcePath, page.sourcePath); } catch { reason = '该表单提交到站外地址，当前 App 不执行。'; }
  if (!reason && new URL(page.sourcePath, FORUM_ORIGIN).pathname === '/register' && form.matches('[data-auth-form],[data-github-form]')) {
    reason = '此表单需要注册资料、规则同意或身份查询的专用确认流程，请进入 App 注册与申请查询继续。';
    fields.forEach((field) => { field.disabled = true; });
  }
  if (!reason) {
    if (form.hasAttribute('data-wardrobe-form') && !forced) {
      // wardrobe.js posts exactly new FormData(form) to the action printed by the site.
      if (new URL(page.sourcePath, FORUM_ORIGIN).pathname !== '/wardrobe' || !form.closest('[data-wardrobe]') ||
          !form.getAttribute('action')?.trim() || !form.querySelector('button[type="submit"]') ||
          !entries.some(entry => /^_?csrf(?:_token)?$/i.test(entry.name) && csrfValid(entry.value))) {
        reason = '页面校验信息缺失或已过期，请刷新后重新核对。';
      } else protocol = 'wardrobe';
    }
    else if ((form.getAttribute('method') || 'get').toLowerCase() === 'get' && !forced && !form.matches('[data-v2-form],[data-settings-form],[data-attachment-checkout],[data-github-form],[data-feedback-form],[data-feedback-reply-form]')) protocol = 'get';
    else if (forced) protocol = forced.protocol;
    else if (form.matches('[data-settings-form]')) protocol = 'settings';
    else if (form.matches('[data-attachment-checkout]')) protocol = 'checkout';
    else if (form.matches('[data-github-form]') && new URL(target, FORUM_ORIGIN).pathname === '/auth/github/start') protocol = 'github';
    else if (form.matches('[data-github-form]') && target === '/auth/github/unlink') protocol = 'github-unlink';
    else if (form.matches('[data-v2-form]') && /^[a-z_]{1,64}$/.test(value(entries, 'action') || '')) { protocol = 'community'; target = '/actions/community'; }
    else if (form.getAttribute('method')?.toLowerCase() === 'post' && !form.hasAttribute('onsubmit')) protocol = 'html';
    else reason = '请在论坛网页中填写此表单。';
    if (protocol === 'community' && ['daily_checkin', 'daily_makeup'].includes(value(entries, 'action') || '')) {
      const action = value(entries, 'action')!, operation = value(entries, 'operation_id');
      if (!operation || operation.includes('[REDACTED]')) { protocol = 'unsupported'; reason = '签到操作标识缺失，请刷新签到数据。'; }
      else { protocol = action === 'daily_checkin' ? 'daily-checkin' : 'daily-makeup'; for (let i = entries.length - 1; i >= 0; i--) if (!['action', 'operation_id', ...(action === 'daily_makeup' ? ['date'] : [])].includes(entries[i].name)) entries.splice(i, 1); }
    }
    if (protocol === 'community' && value(entries, 'action') === 'dm_send') { protocol = 'unsupported'; reason = '私信需要先核验收件人，请返回消息会话发送。'; }
  }
  const csrfOverride = ['community', 'daily-checkin', 'daily-makeup', 'feedback-create', 'feedback-vote', 'feedback-delete', 'feedback-reply', 'feedback-reply-delete', 'feedback-status'].includes(protocol);
  if (protocol !== 'wardrobe' && protocol !== 'get' && protocol !== 'unsupported' && !(csrfOverride ? csrfValid(secret.csrf) : csrfValid(value(entries, '_csrf')) || csrfValid(secret.csrf))) { protocol = 'unsupported'; reason = '页面校验信息缺失或已过期，请刷新后重新核对。'; }
  const buttonElements = Array.from(form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button[type="submit"],button:not([type]),input[type="submit"]'));
  const buttonSecrets: Descriptor['buttons'] = {};
  const buttons = (buttonElements.length ? buttonElements : [null]).map((button, index) => {
    const buttonKey = `${key}-submit-${index}`;
    const visibleLabel = button instanceof HTMLInputElement ? button.value.trim() : button ? Array.from(button.childNodes).flatMap(child => runs(child, page.sourcePath)).map(run => run.text).join('').replace(/\s+/g, ' ').trim() : '';
    const buttonLabel = button ? visibleLabel || button.getAttribute('aria-label')?.trim() || button.getAttribute('title')?.trim() || noticeSubmitLabel(form, page.sourcePath) || '提交' : forced?.title || '提交';
    const confirmation = button?.getAttribute('data-confirm') || form.getAttribute('data-confirm') || (/删除|撤销|解除|解绑|注销|支付|兑换|购买|生成单人邀请码/.test(buttonLabel) || protocol === 'checkout' || protocol === 'github-unlink' ? `确认执行“${buttonLabel || '此操作'}”？` : undefined);
    const override = button?.hasAttribute('formaction') || button?.hasAttribute('formmethod');
    buttonSecrets[buttonKey] = { ...(button?.name ? { name: button.name, value: button.value } : {}), confirmation };
    const originalDisabled = protocol === 'wardrobe' && !button?.matches('button[type="submit"]:not(:disabled):not([aria-disabled="true"])') ||
      protocol === 'daily-checkin' && !!form.closest('[data-checkin-signed="1"]') ||
      Boolean(button?.matches(':disabled')) && !fields.some((field) => !field.disabled && field.type !== 'hidden');
    return { key: buttonKey, label: buttonLabel || '提交', disabled: Boolean(reason || originalDisabled || override), ...(reason || originalDisabled || override ? { reason: reason || (override ? '请在论坛网页中完成此操作。' : button?.getAttribute('title') || '当前账号或页面未允许此操作。') } : {}), confirmation };
  });
  const checkedValues: Record<string, string> = {};
  form.querySelectorAll<HTMLInputElement>('input[type=checkbox][name],input[type=radio][name]').forEach((input) => { checkedValues[input.name] = input.value; });
  const captcha = form.querySelector<HTMLImageElement>('img[data-captcha-refresh]');
  const captchaLink = captcha ? href(captcha.getAttribute('src'), page.sourcePath) : undefined;
  let captchaRefresh: string | undefined;
  try { if (captcha?.dataset.captchaRefresh) captchaRefresh = endpoint(captcha.dataset.captchaRefresh, page.sourcePath); } catch { /* A remote captcha endpoint is not adopted. */ }
  const result = { key, title: forced?.title || form.getAttribute('aria-label') || text(form.querySelector('legend,h2,h3')) || buttons[0].label, fields, buttons, ...(captchaLink && !captchaLink.external ? { captcha: { src: requestPath(captchaLink.href), label: captcha?.alt || '验证码' } } : {}), reason };
  secret.forms.set(key, { protocol, endpoint: forced ? '/actions/community' : target, entries: forced?.entries || entries, fields, buttons: buttonSecrets, csrfOverride, checkedValues, captchaRefresh });
  buttons.forEach((button) => { buttonSecrets[button.key].disabled = button.disabled; buttonSecrets[button.key].reason = button.reason; });
  page.forms.push(result);
  return result;
}

type SectionKind = 'account' | 'notice' | 'filters';
const sectionLabels = { account: '账户导航', notice: '消息分类', filters: '阅读状态' };
const noticeLabel = /^(全部通知|回复与提及|收到的喜欢|作者动态|系统通知|站务通知|私信|通知偏好)(?:\s*[（(]?([0-9][\d,，]*\+?)[）)]?)?$/;

const pageNumber = /^第\s*[1-9]\d*\s*页$/;
const noticeBody = 'article,.o-message-item,.o-message-body,.o-content,blockquote,pre,form,details';
function targetKey(target: string) {
  const url = new URL(target, FORUM_ORIGIN);
  url.searchParams.sort();
  return url.href;
}

// Only group neighbouring site links. A form, a download or unrelated text
// ends a run and is still handled by the normal page walker.
function sectionNavigation(main: Element, page: AppPageData, ignored: WeakSet<Element>, key: () => string) {
  const groups = new Map<Element, AppPageNode>();
  const source = new URL(page.sourcePath, FORUM_ORIGIN);
  if (!['/account', '/notice', '/appeal', '/governance', '/wardrobe'].includes(source.pathname)) return groups;
  source.searchParams.sort();
  const links = new Map<Element, { variant: SectionKind; item: AppNavigationItem; target: URL }>();
  for (const link of main.querySelectorAll('a[href]')) {
    if (link.closest('form,.o-mobile-nav,.o-header,.o-site-footer,.o-message-item,.o-message-body,.o-content,[hidden],[aria-hidden="true"],[download],[data-download-ready],[data-ob-zip-dl]') ||
        link.querySelector('button,select,input,textarea,img:not([aria-hidden="true"])')) continue;
    const dest = href(link.getAttribute('href'), page.sourcePath);
    if (!dest || dest.external) continue;
    const target = new URL(dest.href, FORUM_ORIGIN);
    const visible = runs(link, page.sourcePath).map(run => run.text).join('').replace(/\s+/g, ' ').trim();
    const notice = visible.match(noticeLabel);
    const label = notice?.[1] || visible;
    if (link.closest('.o-pagination') && (source.pathname !== '/notice' || label !== '通知偏好')) continue;
    if (!label || label.length > 24) continue;
    let variant: SectionKind;
    if (source.pathname === '/notice' && target.pathname === '/notice' && /^(全部|只看未读)$/.test(label)) variant = 'filters';
    else if (source.pathname === '/notice' && ['/notice', '/account'].includes(target.pathname) && notice) variant = 'notice';
    else if (['/account', '/appeal', '/governance', '/wardrobe'].includes(target.pathname) &&
        (link.closest('.o-account-nav') || source.pathname === '/account' && /^(我的成长|O币\s*钱包|我的邀请|处置与申诉|通知偏好)$/.test(label))) variant = 'account';
    else continue;
    const parent = link.parentElement;
    const element = parent?.matches('li,div,span,p') && !parent.id && parent.childElementCount === 1 && text(parent) === text(link) ? parent : link;
    const active = '[aria-current="page"],[aria-current="true"],[aria-selected="true"],.is-active,.active,.is-current';
    const current = link.matches(active) || element.matches(active);
    const disabled = Boolean(link.closest('[aria-disabled="true"],.is-disabled,.disabled'));
    target.searchParams.sort();
    links.set(element, { variant, item: { label, value: notice?.[2], href: dest.href, current, disabled }, target });
  }
  const preferences = new Set<string>();
  for (const [first, entry] of links) {
    if (ignored.has(first) || first.closest('.o-pagination')) continue;
    const siblings = [first];
    for (let sibling = first.nextSibling; sibling; sibling = sibling.nextSibling) {
      if (sibling.nodeType === 8 || sibling.nodeType === 3 && !text(sibling)) continue;
      if (!(sibling instanceof Element) || links.get(sibling)?.variant !== entry.variant) break;
      siblings.push(sibling);
    }
    if (siblings.length < 2) continue;
    const entries = siblings.map(element => links.get(element)!);
    const items = entries.map(candidate => candidate.item);
    if (!items.some(item => item.current)) {
      const exact = entries.find(candidate => candidate.target.href === source.href);
      if (exact) exact.item.current = true;
      else {
        // A category URL may be combined with separate read-state or paging parameters.
        const matches = entries.filter(({ target }) => target.pathname === source.pathname && target.hash === source.hash && target.search &&
          Array.from(target.searchParams).every(([name, value]) => source.searchParams.get(name) === value));
        if (matches.length === 1) matches[0].item.current = true;
      }
    }
    if (entry.variant === 'notice') {
      for (const { item, target } of entries) {
        if (item.label === '通知偏好' && !item.disabled && !item.current) preferences.add(target.href);
      }
    }
    siblings.slice(1).forEach(element => ignored.add(element));
    groups.set(first, { key: key(), kind: 'navigation', variant: entry.variant, label: sectionLabels[entry.variant], items, children: [] });
  }
  // Inline paragraphs are rendered as a single set of runs, so skipping only
  // the anchor in walk() would leave the duplicate preference link visible.
  if (preferences.size) for (const [element, { item, target }] of links) {
    if (item.label !== '通知偏好' || item.disabled || item.value || !preferences.has(target.href) ||
        groups.has(element) || ignored.has(element) || element.closest(noticeBody)) continue;
    const paragraph = element.closest('p');
    if (paragraph) {
      if (paragraph.id || paragraph.querySelector('button,input,select,textarea,img,[id]') || paragraph.querySelectorAll('a').length !== 1) continue;
      const remainder = text(paragraph).replace('通知偏好', '').trim();
      if (!remainder) paragraph.remove();
      else if (pageNumber.test(remainder)) element.remove();
    } else if (!element.id) {
      const prose = Array.from(element.parentNode?.childNodes || []).some(sibling =>
        sibling.nodeType === 3 && text(sibling) && !pageNumber.test(text(sibling)));
      if (!prose) element.remove();
    }
  }
  const title = main.querySelector('h1');
  if (groups.size && title && !title.id && !title.closest('article,form,a') && !title.querySelector('a,button,input,select,textarea,img,[id]') && text(title) === page.title) {
    ignored.add(title);
    const kicker = title.previousElementSibling;
    if (kicker?.matches('span,p,small,div') && !kicker.id && !kicker.children.length && text(kicker) === 'GROWTH & O-COIN WALLET') ignored.add(kicker);
  }
  return groups;
}

// Keep the ordinary walker for links, forms and explanatory text. Only replace
// unambiguous settings-page controls, never execute the site's event handlers.
function settingsControls(main: Element, page: AppPageData, nodes: Map<Element, AppPageNode>, ignored: WeakSet<Element>, key: () => string) {
  if (page.title !== '个人设置' || !['/account', '/setup'].includes(new URL(page.sourcePath, FORUM_ORIGIN).pathname)) return;
  const excluded = 'article,form,blockquote,pre,details,.o-content,[hidden],[aria-hidden="true"],[aria-disabled="true"],.disabled,:disabled';
  const title = main.querySelector('h1');
  if (title && !title.closest(excluded + ',a')) {
    if (!title.id && !title.querySelector('a,button,input,select,textarea,img,[id]')) ignored.add(title);
    const header = title.closest('.o-settings-heading,header');
    const controls = header ? header.querySelectorAll('a,button') : [title.nextElementSibling];
    const historyBack = /^(?:javascript:\s*)?(?:return\s+)?(?:window\.)?history\.(?:back\(\)|go\(-1\))\s*;?\s*(?:return\s+false;?)?$/i;
    for (const control of controls) {
      if (!control?.matches('a,button') || control.closest(excluded + ',[download],[data-download-ready],[data-ob-zip-dl],[aria-controls]')) continue;
      const label = text(control) || control.getAttribute('aria-label') || '';
      if (!/^(?:[←‹«]\s*)?返回(?:上一页)?$/.test(label)) continue;
      const target = control.getAttribute('href')?.trim() || '';
      const handler = control.getAttribute('onclick')?.trim() || '';
      if (handler && !historyBack.test(handler)) continue;
      const homeFallback = href(target, page.sourcePath)?.href === '/' && (/^[←‹«]/.test(label) || handler);
      if (target === '#' || homeFallback || (/^javascript:/i.test(target) && historyBack.test(target)) || (!target && handler)) {
        nodes.set(control, { key: key(), kind: 'back', label: '返回' });
      }
    }
  }
  const crumb = main.querySelector('.o-breadcrumb');
  if (crumb && !crumb.id && !crumb.closest(excluded) && crumb.querySelectorAll('a').length === 1 &&
      !crumb.querySelector('button,form,input,select,textarea,img,[id],[download],[data-download-ready]')) {
    const home = crumb.querySelector('a')!;
    if (href(home.getAttribute('href'), page.sourcePath)?.href === '/' && text(home) === 'O站' &&
        /^O站\s*[/›>»]?\s*个人设置$/.test(text(crumb))) ignored.add(crumb);
  }

  for (const copy of main.querySelectorAll('button')) {
    if (copy.closest(excluded + ',a,[aria-controls]') || !/^复制(?:\s*UID)?$/i.test(text(copy))) continue;
    const row = copy.closest('.o-settings-login-id') || copy.closest('.o-settings-uid-actions')?.parentElement || copy.parentElement;
    if (!row || row === main) continue;
    const plain = (element: Element) => !element.closest(excluded + ',a,button') && !element.querySelector('a,button,form,img,input,textarea,select,[hidden],[aria-hidden="true"]');
    const fields = Array.from(row.querySelectorAll('span,b,strong,code,.o-settings-label')).filter(item => !item.children.length && plain(item));
    const labels = fields.filter(item => /^UID\s*[:：]?$/i.test(text(item)));
    const values = fields.filter(item => /^\d+$/.test(text(item)));
    if (labels.length !== 1 || values.length !== 1) continue;
    const uid = text(values[0]);
    if (['data-copy-uid', 'data-uid', 'data-copy-text'].some(attr => copy.hasAttribute(attr) && copy.getAttribute(attr) !== uid)) continue;
    const identity = row.closest('.o-settings-identity') || row.parentElement;
    const person = identity?.querySelector('.o-settings-person-name') || (identity !== main ? identity : null);
    const name = person?.querySelector(person.matches('.o-settings-person-name') ? 'h2,:scope > strong' : ':scope > h2,:scope > strong');
    const level = Array.from(person?.querySelectorAll('span,.o-level') || []).find(item => /^Lv\.?\s*\d+$/i.test(text(item)) && plain(item));
    const member: Extract<AppPageNode, { kind: 'member-id' }> = { key: key(), kind: 'member-id', uid };
    if (name && name !== values[0] && !name.id && level && !level.id && plain(name) && !name.contains(level) && text(name)) {
      member.name = text(name); member.level = text(level);
      ignored.add(name); ignored.add(level);
    }
    ignored.add(labels[0]); ignored.add(values[0]);
    nodes.set(copy, member);
  }
}

function bindForms(page: AppPageData, doc: Document): PageSecret {
  const secret: PageSecret = { csrf: doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '', forms: new Map(), discussions: new Map(), calendars: new Map(), busy: false, stale: new Set(), retryAt: 0, sequence: 0 };
  secrets.set(page, secret);
  return secret;
}

const replyOwner = '.o-reply, .o-reply-child';
const excludedSource = '[hidden],[aria-hidden="true"],.o-content,.o-quote,blockquote,pre,template';
const isRowReport = (form: HTMLFormElement) => Boolean(form.closest('.o-reply-report') ||
  (form.closest(replyOwner) && form.querySelector('input[name=action][value=report]')));

// Keep each operation tied to the original server form, not the displayed
// floor number or reply_focus (which points at the parent for a nested reply).
export function replyControls(row: Element, sourcePath: string): { report?: AppPageData; manage?: boolean } {
  const anchor = /^(reply|hui)-([1-9]\d*)$/.exec(row.id);
  if (!anchor || row.closest(excludedSource) || row.ownerDocument.querySelectorAll('#' + row.id).length !== 1) return {};
  const own = (node: Element) => node.closest(replyOwner) === row && !node.closest(excludedSource);
  const forms = Array.from(row.querySelectorAll<HTMLFormElement>('form:not([data-reply-compose],[data-editor])')).filter(own);
  const manage = forms.some(form => !isRowReport(form) && !form.closest('.o-reply-like')) ||
    Array.from(row.querySelectorAll('.o-reply-more a[href]')).some(own);
  const reports = forms.filter(isRowReport);
  const form = reports[0];
  if (reports.length !== 1 || !form.matches('[data-v2-form]') || form.querySelector('button:disabled,button[aria-disabled="true"]')) return { manage };
  const entries = collect(form);
  const single = (name: string) => entries.filter(entry => entry.name === name).length === 1 ? value(entries, name) : undefined;
  const type = single('target_type');
  const target = single('target_id') ?? single('id');
  if (single('action') !== 'report' || target !== anchor[2] || !type || /^(topic|post|msg|user)$/.test(type) ||
      (type === 'hui' && anchor[1] !== 'hui') || entries.filter(entry => entry.name === 'target_id').length > 1 ||
      entries.filter(entry => entry.name === 'id').length > 1) return { manage };
  const report: AppPageData = { status: 'ready', sourcePath, title: '举报评论', nodes: [], forms: [], issues: [] };
  const secret = bindForms(report, row.ownerDocument);
  const model = register(report, secret, form);
  const reason = model.fields[0];
  if (model.reason || model.captcha || model.buttons.length !== 1 || model.buttons[0].disabled ||
      model.fields.length !== 1 || reason.name !== 'reason' || !['text', 'textarea'].includes(reason.type) ||
      reason.disabled || reason.readOnly || secret.forms.get(model.key)?.protocol !== 'community') return { manage };
  return { report, manage };
}

export function parseAppPage(html: string, path: string): AppPageData {
  const sourcePath = appPagePath(path), doc = new DOMParser().parseFromString(html, 'text/html');
  const page: AppPageData = { status: 'unsupported', sourcePath, title: text(doc.querySelector('h1')) || doc.title.split('·')[0].trim() || '社区', nodes: [], forms: [], issues: [] };
  const secret = bindForms(page, doc);
  const zipUnlocks = parseZipUnlockContexts(html, sourcePath);
  const registrationQuery = new URL(sourcePath, FORUM_ORIGIN).pathname === '/register' && doc.querySelector('form.o-application-query[data-auth-form][action="/actions/login"]');
  if (!registrationQuery && (doc.body.dataset.page === 'login' || doc.querySelector('form[data-auth-form][action="/actions/login"]'))) return { ...page, status: 'login_required' };
  if (doc.querySelector('#challenge-form,#challenge-running') || /Just a moment/i.test(doc.title)) { page.issues.push('当前请求需要重新完成站点访问校验，尚未取得可用页面数据。'); return page; }
  const feedbackOnly = new URL(sourcePath, FORUM_ORIGIN).pathname === '/' && /^(#home-feedback|#feedback-)/.test(new URL(sourcePath, FORUM_ORIGIN).hash);
  const checkinOnly = new URL(sourcePath, FORUM_ORIGIN).pathname === '/' && new URL(sourcePath, FORUM_ORIGIN).hash === '#app-checkin';
  const managementOnly = new URL(sourcePath, FORUM_ORIGIN).pathname === '/msg';
  let main = feedbackOnly ? doc.querySelector('[data-feedback-box]') : doc.querySelector('main,#mian');
  const pageUrl = new URL(sourcePath, FORUM_ORIGIN);
  const isLeaderboard = pageUrl.pathname === '/' && (pageUrl.searchParams.get('view') === 'ranks' || pageUrl.hash === '#home-ranks');
  // The current site serves the entire homepage for the old ranks URL. Do not
  // import unrelated widgets or the feedback forms from outside the rank block.
  if (isLeaderboard && main && !main.querySelector('[data-rank-card]')) {
    const board = main.querySelector('.o-home-ranks');
    if (board || main.matches('.o-home')) {
      page.title = text(main.querySelector('#home-ranks')) || '风云榜';
      main = board;
    }
  }
  if (managementOnly && main) {
    const holder = doc.createElement('main');
    const anchor = new URL(sourcePath, FORUM_ORIGIN).hash.slice(1);
    const scoped = /^(reply|hui)-[1-9]\d*$/.test(anchor);
    const rows = scoped ? main.querySelectorAll('#' + anchor) : [];
    const row = rows.length === 1 && rows[0].matches(replyOwner) ? rows[0] : null;
    const applies = (node: Element) => !node.closest(excludedSource + ',.o-reply-report,.o-pagination') &&
      (scoped ? row && node.closest(replyOwner) === row : !node.closest(replyOwner + ',#post-comments,.o-discussion'));
    const managementTitle = scoped ? '评论管理' : '帖子管理与可用操作';
    const read = doc.createElement('a');
    read.href = sourcePath; read.textContent = scoped ? '返回评论' : '返回 App 帖子阅读与回复';
    holder.append(read);
    const context = row?.querySelector(':scope > .o-reply-body-col > .o-reply-head, :scope > .o-topic-meta');
    if (context) {
      const heading = doc.createElement('h2');
      heading.textContent = [text(context.querySelector('.o-reply-author-name')), text(context.querySelector('.o-floor'))].filter(Boolean).join(' · ');
      if (heading.textContent) holder.append(heading);
    }
    const initial = holder.childElementCount;
    for (const form of main.querySelectorAll<HTMLFormElement>('form')) {
      if (!applies(form) || form.matches('[data-editor],[data-reply-compose]') || isRowReport(form)) continue;
      const action = form.querySelector<HTMLInputElement>('input[name=action]')?.value;
      if (action === 'report' && /^(reply|hui|comment)$/.test(form.querySelector<HTMLInputElement>('input[name=target_type]')?.value || '')) continue;
      const group = doc.createElement('details'), label = doc.createElement('summary');
      label.textContent = action === 'report' ? '举报帖子' : form.closest('details')?.matches('.o-reply-edit') ? '编辑评论'
        : form.closest('details')?.matches('.o-reply-delete') ? '删除评论'
          : text(form.querySelector('button[type=submit],button:not([type])')) || form.getAttribute('aria-label') || '查看操作';
      group.append(label, form.cloneNode(true)); holder.append(group);
    }
    const seen = new Set<string>();
    for (const link of main.querySelectorAll<HTMLAnchorElement>('.o-v2-actions a[href],.o-topic-tools a[href],.o-topic-edit a[href],.o-topic-delete a[href],.o-reply-more a[href],[data-mod-panel] a[href],a.btn[href],a[href^="/add?"]')) {
      if (!applies(link) || seen.has(link.getAttribute('href')!)) continue;
      seen.add(link.getAttribute('href')!); holder.append(link.cloneNode(true));
    }
    if (holder.childElementCount === initial) {
      const note = doc.createElement('p'); note.textContent = scoped ? '这条评论暂时没有可用的管理操作。' : '当前帖子没有其他可用操作。'; holder.append(note);
    }
    main = holder; page.title = managementTitle;
  }
  if (checkinOnly) {
    const holder = doc.createElement('main');
    const candidates = Array.from(doc.querySelectorAll('[data-checkin-widget],[data-growth-total],[data-growth-badge],[data-growth-progress],[data-growth-history],[data-xp-task],[data-daily-login],[data-daily-checkin]')).map((node) => node.closest('[data-checkin-widget],.o-growth-header,.o-growth-section,.o-growth-stats,.o-growth-tasks') || node);
    const unique = Array.from(new Set(candidates)).filter((node, index, all) => !all.some((ancestor, other) => other !== index && ancestor.contains(node)));
    const seen = new Set<string>();
    for (const node of unique) {
      // Some home layouts supply the identical widget for desktop and mobile.
      if (seen.has(node.outerHTML)) continue;
      seen.add(node.outerHTML);
      holder.append(node.cloneNode(true));
    }
    main = holder; page.title = '签到成长';
    if (!holder.childElementCount) { page.issues.push('当前首页未提供签到或成长上下文，请登录后刷新。'); if (doc.querySelector('a.o-login,form[action="/actions/login"]')) page.status = 'login_required'; return page; }
  }
  if (!main) { page.issues.push('未找到可识别的页面正文，请重试读取。'); return page; }
  if (feedbackOnly) page.title = text(main.querySelector('h2')) || '社区意见箱';
  let sequence = 0;
  const ignored = new WeakSet<Element>();
  const key = () => `node-${sequence++}`;
  const sections = sectionNavigation(main, page, ignored, key);
  const personal = ['/setup', '/account'].includes(pageUrl.pathname) &&
    (page.title === '个人设置' || Boolean(main.querySelector('.o-setup-profile-top [data-account-uid]')));
  if (personal) page.title = '个人设置';
  settingsControls(main, page, sections, ignored, key);
  if (personal) {
    const top = main.querySelector('.o-setup-profile-top');
    const identity = top && setupHeader(top, sourcePath);
    if (top && identity) {
      // /setup uses a separate avatar form and keeps the cropper in a closed
      // dialog. Bind only this form and the matching server-provided UID.
      const form = top.querySelector<HTMLFormElement>('form[data-settings-form]');
      const avatar = form?.querySelector('input[type=file][name=img][data-avatar-auto-submit]');
      const canMerge = !top.querySelector('a[href]') && top.querySelectorAll('form').length === Number(!!form) &&
        Array.from(top.querySelectorAll('button')).every(button => button.matches('[data-copy-uid],[data-save-uid]') ||
          (form && button.closest('form') === form && button.matches('[type=submit],:not([type])'))) &&
        (!form || (avatar && !avatar.matches(':disabled') &&
        form.querySelectorAll('input:not([type=hidden]),select,textarea').length === 1 &&
        form.querySelectorAll('button:not([type=button]),input[type=submit]').length <= 1));
      if (canMerge) {
        if (form) {
          const model = register(page, secret, form);
          identity.uploadKey = model.key;
          model.title = '上传头像';
          if (model.buttons[0].label === '提交') model.buttons[0].label = '上传头像';
        }
        for (const link of main.querySelectorAll('.o-setup-head-links a[href]')) {
          const dest = href(link.getAttribute('href'), sourcePath);
          if (dest && !dest.external && new URL(dest.href, FORUM_ORIGIN).pathname === '/user' &&
              /^个人主页$/.test(text(link))) { identity.profile = dest.href; ignored.add(link); }
          if (/^[←‹«]?\s*返回(?:上一页)?$/.test(text(link)) && !link.hasAttribute('download')) ignored.add(link);
        }
        sections.set(top, { key: key(), kind: 'identity-card', identity, anchor: top.id || undefined });
      }
    }
  }
  const footprints = parseFootprints(main, sourcePath);
  if (footprints.size) page.title = '我的足迹';
  const containsControls = (element: Element | null) => Boolean(element && (element.matches('form,button,input,select,textarea') || element.querySelector('form,button,input,select,textarea')));
  const metricModel = (element: Element) => {
    const detail = element.getAttribute('title')?.trim() || element.getAttribute('aria-label')?.trim() || '';
    if (!detail) return undefined;
    const numeric = (value: string) => /^\d[\d,.，]*(?:\s*[万亿kKmM])?\+?$/.test(value);
    const counts = Array.from(element.querySelectorAll('strong')).filter(count => !count.closest('form,button,a') && !containsControls(count) && !count.querySelector('a[href],img,video,audio'));
    let count: Element | undefined = counts.length === 1 && numeric(text(counts[0])) ? counts[0] : undefined;
    if (!counts.length && !containsControls(element) && !element.querySelector('a[href],img:not([aria-hidden="true"]),video,audio')) {
      const pieces = runs(element, sourcePath).map(run => run.text.trim()).filter(Boolean);
      if (pieces.length === 1 && numeric(pieces[0])) count = element;
    }
    const kind: AppTopicCard['metrics'][number]['kind'] = detail === '浏览量' ? 'views' : detail === '点赞量' ? 'likes' : detail === '回复数' ? 'replies' : /^获投\s*\d[\d,]*\s*O币/.test(detail) ? 'coins' : 'other';
    const label = kind === 'views' ? '浏览' : kind === 'likes' ? '点赞' : kind === 'replies' ? '回复' : kind === 'coins' ? '获投O币' : detail;
    let hasRemainder = false;
    if (count && count !== element) {
      const remainder = element.cloneNode(true) as Element;
      remainder.querySelectorAll('strong')[Array.from(element.querySelectorAll<Element>('strong')).indexOf(count)]?.remove();
      remainder.querySelectorAll('script,style,noscript,svg,[hidden],[aria-hidden="true"]').forEach(child => child.remove());
      hasRemainder = Boolean(text(remainder) || remainder.querySelector('a[href],img,form,button,input,select,textarea,video,audio'));
    }
    return { metric: { label, value: count ? text(count) : '', detail, kind }, count, hasRemainder };
  };
  let profilePagination: Extract<AppPageNode, { kind: 'navigation' }> | undefined;
  function actionForm(element: Element, protocol: Protocol, entries: Entry[], fields: AppPageField[], title: string): AppPageNode {
    const form = doc.createElement('form'); form.method = 'post';
    const model = register(page, secret, form, { protocol, entries, title });
    model.fields = fields; secret.forms.get(model.key)!.fields = fields;
    model.buttons[0].disabled ||= element.matches(':disabled');
    secret.forms.get(model.key)!.buttons[model.buttons[0].key].disabled = model.buttons[0].disabled;
    if (element.matches(':disabled')) model.buttons[0].reason = element.getAttribute('title') || '当前账号未允许此操作。';
    if (/delete/.test(protocol)) { model.buttons[0].confirmation = `确认${title}？删除后无法恢复。`; secret.forms.get(model.key)!.buttons[model.buttons[0].key].confirmation = model.buttons[0].confirmation; }
    return { key: key(), kind: 'form', formKey: model.key };
  }
  const isAccount = pageUrl.pathname === '/account';
  if (isAccount && !main.querySelector('.o-case-card')) {
    // Account sections share their empty-state markup. Only classify the case list itself.
    const visible = (node: Element) => !node.closest('[hidden],[aria-hidden="true"],template,dialog:not([open]),nav,.o-content,form,blockquote');
    const headings = Array.from(main.querySelectorAll('h1,h2,h3')).filter(visible);
    const cases = /^(cases?|appeals?)$/.test(pageUrl.searchParams.get('view') || '') ||
      headings.some(heading => /^(处置|处罚)与申诉$/.test(text(heading)));
    const empty = Array.from(main.querySelectorAll('.o-account-empty,h2,h3,h4,p,strong')).some(node =>
      visible(node) && (cases && node.matches('.o-account-empty') ||
        /^(?:目前|当前)?(?:没有|暂无|无)(?:任何)?(?:处置|处罚)(?:或|和|与)申诉记录[。！!]?/.test(text(node).replace(/\s+/g, ''))));
    if (empty) page.emptyCases = true;
  }
  const isEvent = pageUrl.pathname === '/events';
  // Only known, non-action fragments are consumed. Sibling links and forms still go through walk().
  function competitionLink(element: Element | null, route: string) {
    if (!element || containsControls(element) || element.matches('[download],[data-download-ready],[data-ob-zip-dl],[id]') ||
        element.closest('[aria-disabled="true"],.disabled,.is-disabled') || element.querySelector('[hidden],a,video,audio')) return;
    const target = href(element.getAttribute('href'), sourcePath);
    if (!target || target.external || new URL(target.href, FORUM_ORIGIN).pathname !== route) return;
    const ids = new URL(target.href, FORUM_ORIGIN).searchParams.getAll('id');
    if (route === '/msg' && (ids.length !== 1 || !positiveId(ids[0]))) return;
    return target.href;
  }
  function competitionAvatar(element: Element) {
    const image = href(element.querySelector('.o-avatar img')?.getAttribute('src'), sourcePath);
    return image && new URL(image.href, FORUM_ORIGIN).href;
  }
  function positionOf(element: Element | null) {
    return text(element) || element?.getAttribute('title')?.trim() || '';
  }
  const calendarFragment = isAccount && pageUrl.searchParams.get('view') === 'app-calendar';
  const isolatedTotal = checkinOnly && main.querySelectorAll('[data-checkin-widget]').length === 1
    ? main.querySelector(':scope > [data-growth-total]') : null;
  const total = isolatedTotal && growthValue(isolatedTotal);
  if (isolatedTotal && total) ignored.add(isolatedTotal);
  const isNotice = pageUrl.pathname === '/notice';
  const view = isNotice ? doc.querySelector('[data-notice-view]')?.getAttribute('data-notice-view') : null;
  const staffDetail = isNotice ? main.querySelector('.o-staff-detail[data-staff-message]') : null;
  const noticeKind = view === 'staff' || (!view && staffDetail) ? 'staff' : view === 'notifications' ? 'notifications' : undefined;
  const requestedView = pageUrl.searchParams.get('view');
  const noticeInbox: MessageInbox | undefined = noticeKind && (!requestedView || requestedView === noticeKind)
    ? { kind: noticeKind, status: 'ready', sourcePath, items: [], readToken: inboxReadToken(doc, noticeKind) } : undefined;
  const readForms = new WeakMap<Element, string>();
  const noticeActions = new WeakMap<AppPageNode, Element>();
  const noticePager = (label: string): AppPageNode => ({
    key: key(), kind: 'navigation', variant: 'pagination', label: '分页', items: [{ label, current: true }], children: [],
  });
  function walk(node: Node, reveal = false): AppPageNode[] {
    if (node.nodeType === 3) {
      const value = node.textContent?.trim();
      if (isNotice && value && pageNumber.test(value) && !node.parentElement?.closest(noticeBody + ',.o-pagination')) return [noticePager(value)];
      return value ? [{ key: key(), kind: 'text', runs: [{ text: value }] }] : [];
    }
    if (!(node instanceof Element) || ignored.has(node) || node.matches('script,style,noscript,template,iframe,object,embed,canvas,output,.o-mobile-nav,.o-header,.o-site-footer')) return [];
    if (node.getAttribute('aria-hidden') === 'true' && !node.matches('.w-avatar-art,.w-title-art')) return [];
    if (node.matches('dialog:not([open])') && !reveal) return [];
    if (node.hasAttribute('hidden') && !reveal && !node.matches('[data-rank-panel],[data-event-rules-box]')) return [];
    const footprint = footprints.get(node);
    if (footprint) return [{ ...footprint, key: key() }];
    const section = sections.get(node);
    if (section) return [section];
    const anchor = node.id || undefined;
    const extra = parseExtraPageControl(node, pageUrl);
    if (extra) return [{ key: key(), kind: 'extra-control', control: extra }];
    if (personal && node.matches('#o-avatar-crop-dialog,.o-setup-avatar-hint,[data-uid-feedback]')) return [];
    if (personal && node.matches('.o-setup-security .o-setup-row')) {
      const part = securityItem(node);
      if (part?.body) {
        const container = part.body.querySelector(':scope > details.o-setup-gh-unlink') || part.body;
        const children = Array.from(container.childNodes).flatMap(child =>
          child === part.heading || child instanceof Element && child.matches('summary') ? [] : walk(child, true));
        return [{ key: key(), kind: 'security-row', item: part.item, children, anchor }];
      }
    }
    if (pageUrl.pathname === '/about' && node.matches('.o-about-section')) {
      const title = node.querySelector(':scope > h2[id]');
      if (title && /^about-[a-z-]+$/.test(title.id) && !title.querySelector('button,a,form')) {
        return [{ key: key(), kind: 'guide-section', title: text(title), anchor: title.id,
          children: Array.from(node.childNodes).flatMap(child => child === title ? [] : walk(child, reveal)) }];
      }
    }
    if (feedbackOnly && node.matches('li.o-feedback-item[data-feedback-item]') && anchor === 'feedback-' + node.getAttribute('data-feedback-item')) {
      const badge = node.querySelector('.o-feedback-text [data-fb-badge]');
      const author = node.querySelector('.o-feedback-meta a.o-feedback-author[href]');
      const profile = href(author?.getAttribute('href') ?? null, sourcePath);
      const time = node.querySelector('.o-feedback-meta time');
      const replied = node.querySelector('.o-feedback-meta [data-fb-staff-replied]:not([hidden])');
      const vote = node.querySelector(':scope > a.o-feedback-vote[href]');
      const destination = href(vote?.getAttribute('href') ?? null, sourcePath);
      const voteLogin = destination && !destination.external && new URL(destination.href, FORUM_ORIGIN).pathname === '/login' ? destination.href : undefined;
      // Only consume known display fields. Authenticated vote/delete/status
      // controls still pass through the original permission-aware form parser.
      const authorPath = profile && !profile.external && new URL(profile.href, FORUM_ORIGIN).pathname === '/user' ? profile.href : undefined;
      for (const item of [authorPath && author, time, replied, voteLogin && vote]) if (item) ignored.add(item);
      const status = text(badge);
      if (badge && !badge.querySelector('button,select,a,form')) badge.remove();
      return [{ key: key(), kind: 'feedback-card', anchor, badge: status || undefined, staff: Boolean(replied),
        author: authorPath ? text(author) : undefined, profile: authorPath, time: text(time) || undefined, voteLogin,
        votes: voteLogin ? text(vote) : undefined, children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
    }
    if (isNotice && !anchor && (node.matches('.o-pagination') || node.matches('p,span') && !node.closest('.o-pagination')) && !node.closest(noticeBody) &&
        !node.querySelector('a,button,input,select,textarea,img,[id],[hidden],[aria-hidden="true"]') && pageNumber.test(text(node))) {
      return [noticePager(text(node))];
    }
    if (checkinOnly && node.matches('[data-checkin-widget]')) {
      const summary = checkinSummary(node, ignored);
      if (total) summary.experience = total.value;
      const children = Array.from(node.childNodes).flatMap(child => walk(child, reveal));
      return [{ key: key(), kind: 'checkin', summary, children }];
    }
    if (checkinOnly || isAccount) {
      const metric = growthValue(node) ?? growthProgress(node);
      if (metric) return [{ key: key(), kind: 'growth-value', ...metric }];
      if (node.matches('.o-calendar-grid')) {
        const cells = calendarCells(node);
        if (cells) return [{ key: key(), kind: 'calendar-grid', cells }];
      }
      if (node.matches('.o-calendar-nav')) {
        return [{ key: key(), kind: 'calendar-nav', children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
      }
      if (node.matches('[data-checkin-calendar]') && !calendarFragment && !node.hasAttribute('data-calendar-lazy')) {
        return [{ key: key(), kind: 'calendar-panel', children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
      }
    }
    const timeline = checkinOnly || isAccount ? growthTimeline(node, sourcePath) : undefined;
    if (timeline) {
      const heading = node.firstElementChild;
      const children = heading?.matches('h1,h2,h3,h4,h5,h6') ? walk(heading, reveal) : [];
      children.push({ key: key(), kind: 'growth-timeline', entries: timeline });
      return [{ key: key(), kind: 'group', anchor, children }];
    }
    if ((isAccount || pageUrl.pathname === '/user') && node.matches('article.o-ui-follow-person')) {
      const heading = node.querySelector(':scope > div > h2');
      const member = heading?.querySelector(':scope > a[href]');
      const target = href(member?.getAttribute('href'), sourcePath);
      const profile = target && !target.external ? new URL(target.href, FORUM_ORIGIN) : null;
      const ids = profile?.searchParams.getAll('identity') || [];
      if (member && heading && target && profile?.pathname === '/user' && ids.length === 1 && ids[0].trim() && text(member) &&
          !member.matches('[download],[data-download-ready],[data-ob-zip-dl]') && !heading.id && !containsControls(heading) &&
          heading.querySelectorAll('a').length === 1 && !heading.querySelector('img,[hidden],[aria-disabled="true"]') &&
          Array.from(heading.childNodes).every(child => child === member || (child instanceof Element
            ? child.matches('.o-level,.o-role,.o-cosmetic-title') : !text(child)))) {
        const badges = Array.from(heading.children).filter(child => child !== member).map(text).filter(Boolean);
        const avatar = node.querySelector(':scope > .o-avatar');
        const image = href(avatar?.querySelector('img')?.getAttribute('src'), sourcePath);
        const plain = (part: Element | null) => {
          if (!part || part.id || containsControls(part) || part.querySelector('a,img,[id],[hidden]') || part.matches('[hidden]')) return;
          ignored.add(part); return text(part);
        };
        const bio = plain(heading.parentElement!.querySelector(':scope > p'));
        const time = plain(heading.parentElement!.querySelector(':scope > .o-flw-time'));
        ignored.add(heading);
        if (avatar && !containsControls(avatar) && !avatar.querySelector('a')) ignored.add(avatar);
        // Only the identity is tappable. Keep all adjacent server actions outside the button.
        return [{ key: key(), kind: 'member-row', name: text(member), href: target.href, badges, bio, time, anchor,
          avatar: image ? new URL(image.href, FORUM_ORIGIN).href : undefined,
          children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
      }
    }
    if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user' && node.matches('.o-pf-hero')) {
      const name = node.querySelector('.o-pf-name-row h1'), level = node.querySelector('.o-pf-name-row .o-level');
      const avatar = node.querySelector('.o-pf-avatar'), meta = node.querySelector('.o-pf-meta-row'), bio = node.querySelector('.o-pf-bio');
      if (text(name) && ![name, level, avatar, meta, bio].some(containsControls)) {
        [name, level, avatar, meta, bio].forEach(element => { if (element) ignored.add(element); });
        const image = href(avatar?.querySelector('img')?.getAttribute('src'), sourcePath);
        return [{ key: key(), kind: 'profile', name: text(name), level: text(level) || undefined, avatar: image ? new URL(image.href, FORUM_ORIGIN).href : undefined, meta: meta ? Array.from(meta.childNodes).map(child => runs(child, sourcePath)).filter(field => field.some(run => run.text.trim())) : [], bio: bio ? runs(bio, sourcePath) : [], children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
      }
    }
    if (node.matches('.o-pf-stats,.o-pf-tabs') && !containsControls(node)) {
      const statistics = node.matches('.o-pf-stats');
      const entries = Array.from(node.children);
      const items = entries.flatMap(element => {
        const label = statistics ? text(element.querySelector('span')) : text(element);
        const value = statistics ? text(element.querySelector('strong')) : undefined;
        if (!label || statistics && !value) return [];
        const target = href(element.getAttribute('href'), sourcePath);
        return [{ label, ...(statistics ? { value } : {}), href: target?.href, current: element.getAttribute('aria-current') === 'page' || element.classList.contains('is-active'), disabled: element.getAttribute('aria-disabled') === 'true' }];
      });
      if (items.length && items.length === entries.length) return [{ key: key(), kind: 'navigation', variant: statistics ? 'statistics' : 'profile-tabs', label: node.getAttribute('aria-label') || (statistics ? '成员统计' : '成员内容'), items, children: [] }];
    }
    if (!managementOnly && node.matches('.o-topic-row')) {
      const validTitle = (link: Element) => {
        const target = href(link.getAttribute('href'), sourcePath), url = target && !target.external ? new URL(target.href, FORUM_ORIGIN) : null;
        return Boolean(url?.pathname === '/msg' && url.searchParams.getAll('id').length === 1 && positiveId(url.searchParams.get('id') || undefined) && (!node.hasAttribute('data-topic-id') || node.getAttribute('data-topic-id') === url.searchParams.get('id')));
      };
      const candidates = Array.from(node.querySelectorAll('h2 a[href]')).filter(validTitle);
      const marked = node.querySelectorAll('h2 a[data-topic-link]');
      const titleLink = marked.length === 1 ? marked[0] : !marked.length && candidates.length === 1 ? candidates[0] : null, target = href(titleLink?.getAttribute('href'), sourcePath);
      const url = target && !target.external ? new URL(target.href, FORUM_ORIGIN) : null;
      if (text(titleLink) && url && titleLink && validTitle(titleLink)) {
        const consumed: Element[] = [titleLink!.closest('h2')!];
        const author = node.querySelector('.o-topic-byline-author'), name = node.querySelector('.o-topic-byline-name'), level = node.querySelector('.o-topic-byline .o-level');
        const time = node.querySelector('.o-topic-meta time'), avatar = node.querySelector('.o-topic-byline img.o-avatar-image'), cover = node.querySelector('.o-topic-cover img,.o-topic-preview img');
        const latest = node.querySelector('.o-metric-time');
        const title = text(titleLink);
        const topic: AppTopicCard = { title, href: target!.href, summary: feedSummary(titleLink!.getAttribute('title'), title), author: text(name) || undefined, authorHref: href(author?.getAttribute('href'), sourcePath)?.href, level: text(level) || undefined, time: text(time) || undefined, timeDetail: time?.getAttribute('title') || time?.getAttribute('datetime') || undefined, avatar: undefined, cover: undefined, tags: [], badges: [], metrics: [] };
        const image = href(avatar?.getAttribute('src'), sourcePath), coverImage = href(cover?.getAttribute('src'), sourcePath);
        if (image) topic.avatar = new URL(image.href, FORUM_ORIGIN).href;
        if (coverImage) topic.cover = new URL(coverImage.href, FORUM_ORIGIN).href;
        [author || name, level, time, avatar, cover].forEach(element => { if (element) consumed.push(element); });
        node.querySelectorAll('.o-post-tags .o-tag').forEach(tag => { topic.tags.push({ label: text(tag), href: href(tag.getAttribute('href'), sourcePath)?.href }); consumed.push(tag); });
        node.querySelectorAll('.o-hot-mark,.o-event-badge,.o-restricted-requirement,.o-topic-lock,.o-access-badge').forEach(badge => { const label = text(badge) || badge.getAttribute('aria-label') || ''; if (label) { topic.badges.push({ label, detail: badge.getAttribute('aria-label') || badge.getAttribute('title') || undefined }); consumed.push(badge); } });
        node.querySelectorAll('.o-topic-metrics .o-metric-item').forEach(metric => {
          const model = metricModel(metric);
          if (model?.count && !model.hasRemainder) { topic.metrics.push(model.metric); consumed.push(metric); }
        });
        if (latest) { topic.latestReply = { text: text(latest), detail: latest.getAttribute('title') || undefined }; consumed.push(latest); }
        if (!consumed.some(containsControls) && !Array.from(node.querySelectorAll('.o-topic-metrics .o-metric-item')).some(containsControls)) {
          consumed.forEach(element => ignored.add(element));
          return [{ key: key(), kind: 'topic-card', topic, children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
        }
      }
    }
    if (node.matches('.o-topic-metrics')) {
      const entries: Extract<AppPageNode, { kind: 'metric-list' }>['entries'] = [];
      for (const element of node.querySelectorAll('.o-metric-item')) {
        if (ignored.has(element) || element.closest('.o-topic-metrics') !== node) continue;
        const model = metricModel(element);
        if (!model) continue;
        if (model.count) ignored.add(model.count);
        const children = model.count === element ? [] : Array.from(element.childNodes).flatMap(child => walk(child, reveal));
        ignored.add(element);
        entries.push({ metric: model.metric, children });
      }
      if (entries.length) return [{ key: key(), kind: 'metric-list', entries, children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
    }
    if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user' && node.matches('.o-profile-reply-card')) {
      const title = node.querySelector('.o-profile-reply-topic'), excerpt = node.querySelector('.o-profile-reply-excerpt'), target = href(title?.getAttribute('href'), sourcePath);
      if (text(title) && target && !target.external && new URL(target.href, FORUM_ORIGIN).pathname === '/msg' && ![title, excerpt, node.querySelector('.o-profile-reply-badge'), node.querySelector('.o-profile-reply-time')].some(containsControls)) {
        const badge = node.querySelector('.o-profile-reply-badge'), time = node.querySelector('.o-profile-reply-time');
        [title, excerpt, badge, time].forEach(element => { if (element) ignored.add(element); });
        return [{ key: key(), kind: 'reply-card', title: text(title), href: target.href, excerpt: text(excerpt), excerptHref: href(excerpt?.getAttribute('href'), sourcePath)?.href, badge: text(badge) || undefined, time: text(time) || undefined, timeDetail: time?.getAttribute('title') || time?.getAttribute('datetime') || undefined, children: Array.from(node.childNodes).flatMap(child => walk(child, reveal)) }];
      }
    }
    if (node.matches('.o-pagination')) {
      const candidates = Array.from(node.querySelectorAll('a[href],[aria-current],[aria-disabled],.o-pager-m-btn,.o-pager-m-num,.o-pager-m-ellipsis'));
      const controls = candidates.filter(element => !candidates.some(parent => parent !== element && parent.contains(element)));
      const items: AppNavigationItem[] = controls.flatMap(element => {
        const link = element.matches('a[href]') ? element : element.querySelector('a[href]');
        const visibleLabel = runs(element, sourcePath).map(run => run.text).join('').replace(/\s+/g, ' ').trim();
        const sourceLabel = [visibleLabel, element.getAttribute('aria-label'), link?.getAttribute('aria-label'), element.getAttribute('title'), link?.getAttribute('title')].map(value => value?.trim() || '').find(value => /[^‹«←›»→<>\s]/.test(value)) || '';
        const rel = link?.getAttribute('rel')?.split(/\s+/) || [];
        const direction = rel.includes('prev') || /上一页|上页/.test(sourceLabel) ? 'previous' : rel.includes('next') || /下一页|下页/.test(sourceLabel) ? 'next' : undefined;
        const label = sourceLabel || (direction === 'previous' ? '上一页' : direction === 'next' ? '下一页' : visibleLabel);
        if (!label) return [];
        const disabled = Boolean(element.closest('[aria-disabled="true"],.is-disabled,.disabled'));
        const current = element.getAttribute('aria-current') === 'page' || element.classList.contains('is-current') || element.classList.contains('active');
        const target = href(link?.getAttribute('href'), sourcePath);
        return [{ label, href: target?.href, current, disabled, direction }];
      });
      if (items.length && !controls.some(containsControls)) {
        controls.forEach(element => ignored.add(element));
        const children = Array.from(node.childNodes).flatMap(child => walk(child, reveal));
        if (isNotice && !items.some(item => item.current)) {
          const marker = children.find(child => child.kind === 'text' && !child.anchor &&
            !child.runs.some(run => run.href) && pageNumber.test(child.runs.map(run => run.text).join('').trim()));
          if (marker?.kind === 'text') {
            const next = items.findIndex(item => item.direction === 'next');
            items.splice(next < 0 ? items.length : next, 0, { label: marker.runs.map(run => run.text).join('').trim(), current: true });
            children.splice(children.indexOf(marker), 1);
          }
        }
        const label = node.getAttribute('aria-label') || '分页';
        if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user' && profilePagination?.label === label) {
          const signature = (item: AppNavigationItem) => JSON.stringify([item.direction || item.label.replace(/[‹«←›»→\s]/g, ''), item.current ? 'current' : item.disabled ? 'disabled' : item.href || 'display']);
          const existing = new Set(profilePagination.items.map(signature));
          for (const item of items) if (!existing.has(signature(item))) { profilePagination.items.push(item); existing.add(signature(item)); }
          profilePagination.children.push(...children);
          return [];
        }
        const result: Extract<AppPageNode, { kind: 'navigation' }> = { key: key(), kind: 'navigation', variant: 'pagination', label, items, children };
        if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user') profilePagination = result;
        return [result];
      }
    }
    if (node.matches('[data-calendar-month],[data-checkin-calendar][data-calendar-lazy]')) {
      const month = node.getAttribute('data-calendar-month') || node.getAttribute('data-calendar-lazy') || '';
      if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) || !csrfValid(secret.csrf)) return [{ key: key(), kind: 'unavailable', label: '签到日历', reason: '日历月份或校验上下文缺失，请刷新签到数据。' }];
      const calendarKey = `calendar-${month}`;
      const disabled = node.matches(':disabled,[aria-disabled="true"]');
      if (!disabled) secret.calendars.set(calendarKey, month);
      if (node.matches('[data-checkin-calendar]') && !calendarFragment) {
        return [{ key: key(), kind: 'calendar-panel', initial: calendarKey, children: [] }];
      }
      return [{ key: key(), kind: 'calendar', label: text(node) || node.getAttribute('aria-label') || month, calendarKey, disabled, inline: calendarFragment || !!node.closest('[data-checkin-calendar]') }];
    }
    if (node.matches('form')) {
      const form = node as HTMLFormElement;
      const forced = form.matches('[data-feedback-form]') ? { protocol: 'feedback-create' as const, entries: [{ name: 'action', value: 'feedback_create' }], title: '提交建议' } : form.matches('[data-feedback-reply-form]') && positiveId(form.getAttribute('data-feedback-reply-form') || undefined) ? { protocol: 'feedback-reply' as const, entries: [{ name: 'action', value: 'feedback_reply_create' }, { name: 'item_id', value: form.getAttribute('data-feedback-reply-form')! }], title: '回复建议' } : undefined;
      const model = register(page, secret, form, forced);
      if ((personal || isAccount) && (form.matches('.o-settings-avatar-form,.o-setup-avatar-form') || form.querySelector('[data-avatar-auto-submit]') || model.buttons.some(button => button.label === '上传头像'))) {
        const avatar = model.fields.find(field => field.type === 'file' && field.name === 'img');
        if (avatar && avatar.label === avatar.name) avatar.label = '头像图片';
        if (avatar && model.fields.length === 1 && model.buttons.length === 1 && model.buttons[0].label === '提交') {
          model.buttons[0].label = '上传头像';
          if (model.title === '提交') model.title = '上传头像';
        }
      }
      const receipt = readForms.get(form);
      return [{ key: key(), kind: 'form', formKey: model.key,
        ...(receipt && !model.fields.length && model.buttons.length === 1 ? { readReceiptFor: receipt } : {}) }];
    }
    if (isLeaderboard && !anchor && node.matches('.o-rank-list > li')) {
      const topic = node.querySelector('a.o-rank-main'), target = competitionLink(topic, '/msg');
      const position = node.querySelector('.o-rank-no'), name = text(topic?.querySelector('.o-rank-title'));
      if (topic && target && name && !containsControls(position) && !position?.querySelector('a')) {
        const meta = text(topic.querySelector('.o-rank-meta'));
        ignored.add(topic); if (position) ignored.add(position);
        return [{ key: key(), kind: 'rank-entry', name, position: positionOf(position), href: target, avatar: competitionAvatar(topic),
          badges: meta ? [meta] : [], score: '', children: Array.from(node.childNodes).flatMap(child => walk(child)) }];
      }
    }
    if (isLeaderboard && !anchor && node.matches('li.o-ranks-row') && node.closest('[data-rank-panel]')) {
      const member = node.querySelector('a.o-ranks-user'), medal = node.querySelector('.o-rank-medal');
      const target = competitionLink(member, '/user');
      const name = text(member?.querySelector('.o-ranks-user-line strong')), score = text(member?.querySelector('.o-ranks-score'));
      if (member && target && name && score && !containsControls(medal) && !medal?.querySelector('a')) {
        const badges = Array.from(member.querySelectorAll('.o-level,.o-role,.o-ranks-user-title'), text).filter(Boolean);
        ignored.add(member); if (medal) ignored.add(medal);
        return [{ key: key(), kind: 'rank-entry', position: positionOf(medal), name, href: target, avatar: competitionAvatar(member),
          badges, score, children: Array.from(node.childNodes).flatMap(child => walk(child)) }];
      }
    }
    if (isEvent && !anchor && node.matches('.o-event-hero')) {
      const top = node.querySelector('.o-event-hero-top');
      const status = text(top?.querySelector('.o-event-status'));
      if (top && status && !containsControls(top) && !top.querySelector('a,img,[id],[hidden]')) {
        const scope = text(top.querySelector('.o-event-sec-pill'));
        const dates = text(top.querySelector('.o-event-dates')).replace(/\s*·\s*/g, ' · ');
        ignored.add(top);
        return [{ key: key(), kind: 'event-overview', status, scope, dates, children: Array.from(node.childNodes).flatMap(child => walk(child)) }];
      }
    }
    if (isEvent && !anchor && node.matches('.o-event-sorts,.o-event-scope-chips')) {
      const sorting = node.matches('.o-event-sorts');
      const items: AppNavigationItem[] = Array.from(node.children).flatMap(item => {
        const target = competitionLink(item, '/events');
        if (!target || !item.matches(sorting ? 'a.o-event-sort-btn' : 'a.o-event-scope-chip') || !text(item)) return [];
        const scope = item.querySelector('.o-event-scope-tag');
        const label = Array.from(item.childNodes).filter(part => part !== scope).map(text).filter(Boolean).join(' · ');
        return [{ label: label || text(item), value: label && scope ? text(scope) : undefined,
          href: target, current: item.matches('.is-current,.is-active,[aria-selected="true"],[aria-current="page"]') }];
      });
      if (items.length && items.length === node.childElementCount) {
        return [{ key: key(), kind: 'navigation', variant: sorting ? 'event-sorts' : 'event-scope',
          label: sorting ? node.getAttribute('aria-label') || '排序方式' : node.parentElement?.getAttribute('aria-label') || '活动', items, children: [] }];
      }
    }
    if (isEvent && !anchor && node.matches('li.o-event-row,article.o-podium-card')) {
      const topic = node.querySelector('a.o-podium-topic,a.o-event-row-title,div.o-podium-topic.is-empty'), target = competitionLink(topic, '/msg');
      const vacancy = topic?.matches('div.o-podium-topic.is-empty') && !topic.querySelector('a,button,form,input,select,textarea,img');
      if (topic && (target || vacancy) && text(topic)) {
        const take = (part: Element | null) => {
          if (!part || part.matches('[id],[hidden]') || containsControls(part) || part.querySelector('a,img:not([aria-hidden="true"]),[id],[hidden]')) return '';
          ignored.add(part);
          return positionOf(part);
        };
        const position = take(node.querySelector('.o-podium-rank,.o-event-row-rank .o-rank-medal'));
        const prize = take(node.querySelector('.o-podium-prize'));
        const excerpt = take(node.querySelector('.o-event-row-excerpt'));
        const member = node.querySelector('a.o-podium-author,a.o-event-row-author'), authorPath = competitionLink(member, '/user');
        let author;
        if (member && authorPath && text(member)) {
          ignored.add(member);
          author = { name: text(member), href: authorPath, avatar: competitionAvatar(member) };
        }
        const metrics = Array.from(node.querySelectorAll('.o-podium-metrics > span,.o-event-row-meta > .o-meta-chip,.o-event-row-title-line > .o-level')).flatMap(part => {
          const value = take(part);
          const label = part.matches('.o-metric-ob') ? '投币' : part.matches('.o-metric-star') ? '评分' : part.matches('.o-metric-like') ? '点赞'
            : part.querySelector('.fa-comment-o') ? '回复' : part.querySelector('.fa-clock-o') ? '时间' : '';
          return value ? [{ label, value }] : [];
        });
        ignored.add(topic);
        return [{ key: key(), kind: 'event-entry', position, prize, title: text(topic), href: target, excerpt, author, metrics,
          children: Array.from(node.childNodes).flatMap(child => walk(child)) }];
      }
    }
    if (node.matches('[data-rank-card]')) {
      const tabs = Array.from(node.querySelectorAll<HTMLElement>('[data-rank-tab]')).flatMap((tab) => {
        const panel = Array.from(node.querySelectorAll<HTMLElement>('[data-rank-panel]')).find((item) => item.dataset.rankPanel === tab.dataset.rankTab);
        if (!panel) return [];
        ignored.add(tab); ignored.add(panel);
        return [{ label: text(tab), selected: tab.matches('[aria-selected="true"],.is-active'), disabled: tab.matches(':disabled,[aria-disabled="true"]'),
          children: Array.from(panel.childNodes).flatMap((child) => walk(child)) }];
      });
      const children = Array.from(node.childNodes).flatMap((child) => walk(child));
      if (tabs.length) children.push({ key: key(), kind: 'tabs', label: node.querySelector('[data-rank-tabs]')?.getAttribute('aria-label') || text(node.querySelector('h2')), tabs });
      return [{ key: key(), kind: 'group', children, anchor }];
    }
    if (node.matches('[data-feedback-thread-toggle]')) {
      const itemId = node.getAttribute('data-feedback-thread-toggle') || undefined;
      const item = node.closest('[data-feedback-item]');
      if (!positiveId(itemId) || item?.getAttribute('data-feedback-item') !== itemId) return [{ key: key(), kind: 'unavailable', label: text(node) || '查看讨论', reason: '讨论对象标识缺失，请刷新意见箱。' }];
      const discussionKey = `discussion-${itemId}`;
      secret.discussions.set(discussionKey, { itemId: itemId!, loggedIn: Boolean(node.closest('[data-feedback-logged-in="1"]') || doc.querySelector('[data-feedback-form]')) });
      return [{ key: key(), kind: 'discussion', label: text(node) || '查看讨论', discussionKey }];
    }
    if (node.matches('[data-feedback-vote],[data-feedback-delete],[data-feedback-reply-delete]')) {
      const protocol = node.hasAttribute('data-feedback-vote') ? 'feedback-vote' : node.hasAttribute('data-feedback-delete') ? 'feedback-delete' : 'feedback-reply-delete';
      const id = node.getAttribute(protocol === 'feedback-vote' ? 'data-feedback-vote' : protocol === 'feedback-delete' ? 'data-feedback-delete' : 'data-feedback-reply-delete') || undefined;
      if (positiveId(id)) return [actionForm(node, protocol, [{ name: 'action', value: protocol.replaceAll('-', '_') }, { name: 'id', value: id! }], [], protocol === 'feedback-vote' ? node.getAttribute('aria-pressed') === 'true' ? '取消支持' : `支持 ${text(node)}` : '删除')];
    }
    if (node.matches('select[data-feedback-status-select]')) {
      const id = node.getAttribute('data-feedback-status-select') || undefined;
      if (positiveId(id)) {
        const wrapper = doc.createElement('form'); wrapper.append(node.cloneNode(true)); wrapper.querySelector('select')!.name = 'status';
        return [actionForm(node, 'feedback-status', [{ name: 'action', value: 'feedback_status' }, { name: 'id', value: id! }], controls(wrapper), '更新建议状态')];
      }
    }
    if (node.matches('button[data-feedback-expand],[data-feedback-more],[data-feedback-thread]')) return [];
    if (node.tagName === 'BUTTON') {
      const controlsId = node.getAttribute('aria-controls'), target = controlsId ? doc.getElementById(controlsId) : null;
      if (target && target !== node && !target.contains(node) && main?.contains(target) && !ignored.has(target) && !node.hasAttribute('data-feedback-thread-toggle')) { ignored.add(target); return [{ key: key(), kind: 'details', label: text(node) || '展开说明', children: Array.from(target.childNodes).flatMap((child) => walk(child, true)) }]; }
      return text(node) ? [{ key: key(), kind: 'unavailable', label: text(node), reason: '此操作需在论坛网页中完成。' }] : [];
    }
    if (isNotice && !anchor && node.matches('p') && node.closest('.o-message-item') && !node.closest('.o-message-body,.o-content') &&
        !containsControls(node) && !node.querySelector('img,[id]') && node.querySelectorAll('a').length === 1) {
      const link = node.querySelector('a[href]');
      if (link && text(link) === text(node) && /^查看(?:通知|帖子|主题|回复|详情)\s*[→›»]?$/.test(text(link))) return walk(link, reveal);
    }
    if (node.tagName === 'A') {
      const link = href(node.getAttribute('href'), sourcePath), label = text(node) || node.getAttribute('aria-label') || node.getAttribute('title');
      if (!link || !label) return [];
      if (node.hasAttribute('data-ob-zip-dl')) {
        const context = zipUnlocks.find(item => item.href === link.href);
        if (context) return [{ key: key(), kind: 'zip', label, context }];
        return [{ key: key(), kind: 'unavailable', label, reason: '附件费用未能确认，请刷新附件信息后重试。' }];
      }
      const url = new URL(link.href, FORUM_ORIGIN);
      const item: AppPageNode = { key: key(), kind: 'link', label, ...link, download: node.hasAttribute('download') || node.hasAttribute('data-download-ready') || (url.pathname === '/attachment' && url.searchParams.get('dl') === '1'), filename: node.getAttribute('download') || undefined };
      if (isNotice && !link.external && !item.download) noticeActions.set(item, node);
      return [item];
    }
    if (node.tagName === 'IMG') {
      const source = href(node.getAttribute('src'), sourcePath);
      return source ? [{ key: key(), kind: 'image', src: new URL(source.href, FORUM_ORIGIN).href, alt: node.getAttribute('alt') || '', small: Boolean(node.closest('.o-avatar,.w-avatar,.o-avatar-small')) }] : [];
    }
    if (node.tagName.toLowerCase() === 'svg') {
      if (!node.matches('.w-avatar-art,.w-title-art') && !node.closest('.w-card')) return [];
      const clean = DOMPurify.sanitize(node.outerHTML, { USE_PROFILES: { svg: true }, FORBID_TAGS: ['script', 'foreignObject', 'animate', 'set'], FORBID_ATTR: ['style'] });
      return clean ? [{ key: key(), kind: 'image', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(clean), alt: node.getAttribute('aria-label') || '装扮预览', small: true }] : [];
    }
    if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user' && node.matches('.o-flw-summary-bar') && !containsControls(node) && Array.from(node.querySelectorAll('*')).every(child => child.matches('span,strong,b,em,i,small,a,br,code,time,mark,s,del,u,sub,sup,abbr'))) return [{ key: key(), kind: 'text', runs: runs(node, sourcePath), anchor }];
    if (/^H[1-6]$/.test(node.tagName)) return [{ key: key(), kind: 'heading', runs: runs(node, sourcePath), level: Number(node.tagName[1]), anchor }];
    if (personal && node.matches('p,dt,dd') && Array.from(node.querySelectorAll('a,button,span,strong,b,code,.o-settings-label')).some(child =>
        ignored.has(child) || sections.get(child)?.kind === 'back' || sections.get(child)?.kind === 'member-id')) {
      return Array.from(node.childNodes).flatMap(child => walk(child, reveal));
    }
    if (footprints.size && node.matches('p') && Array.from(node.querySelectorAll('button,input,label')).some(child => footprints.has(child))) {
      return Array.from(node.childNodes).flatMap(child => walk(child, reveal));
    }
    if (node.matches('p,pre,blockquote,dt,dd')) return [{ key: key(), kind: 'text', runs: runs(node, sourcePath, node.tagName === 'PRE' ? { code: true } : {}), anchor }, ...Array.from(node.querySelectorAll('img,button,select[data-feedback-status-select]')).flatMap((child) => walk(child, reveal))];
    if (node.tagName === 'TABLE') return [{ key: key(), kind: 'table', rows: Array.from(node.querySelectorAll('tr')).map((row) => Array.from(row.querySelectorAll('th,td')).map((cell) => runs(cell, sourcePath))) }];
    if (node.tagName === 'DETAILS') return [{ key: key(), kind: 'details', label: text(node.querySelector(':scope > summary')) || '展开详情', children: Array.from(node.childNodes).filter((child) => !(child instanceof Element && child.tagName === 'SUMMARY')).flatMap((child) => walk(child, true)), anchor }];
    if (node.matches('input,select,textarea,summary')) return [];
    const detail = node === staffDetail;
    const row = isNotice && (detail || node.matches('.o-message-item')) &&
      !node.parentElement?.closest('.o-message-item,.o-staff-detail,.o-message-body,.o-content,blockquote,form') ? parseInboxRowState(node) : undefined;
    if (row) {
      // Consume the display badge once, before walking its header. Otherwise
      // a second, plain-text “未读” outlives the successful acknowledgement.
      const badge = node.querySelector('.o-message-unread');
      if (badge && !badge.closest('.o-message-body,.o-content,a,form') && !containsControls(badge) &&
          !badge.querySelector('a,img') && !badge.id) badge.remove();
      if (staffDetail && !detail) row.messageId = undefined;
      if (row.messageId && row.unread && noticeInbox) {
        const action = noticeInbox.kind === 'staff' ? 'staff_message_read' : 'message_read';
        for (const form of node.querySelectorAll('form')) {
          if (form.closest('.o-message-body,.o-content') || !form.querySelector('input[name="action"][value="' + action + '"]')) continue;
          const target = form.querySelector<HTMLInputElement>('input[name="id"],input[name="message_id"]');
          if (!target || target.value === row.messageId) readForms.set(form, row.messageId);
        }
      }
    }
    const children = Array.from(node.childNodes).flatMap((child) => walk(child, reveal));
    if (!children.length) return [];
    if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user' && node.matches('section.o-pf-content') && !anchor && node.getAttributeNames().every(name => name === 'class') && Array.from(node.classList).every(name => ['panel', 'o-pf-content'].includes(name))) return children;
    if (row) {
      const time = text(node.querySelector('time')) || undefined;
      let messageHref: string | undefined;
      const heading = children[0];
      const target = noticeRowTarget(node, sourcePath);
      const caseUpdate = target.caseUpdate;
      const action = target.action && children.find(item => noticeActions.get(item) === target.action);
      if (!detail && heading.kind === 'heading' && heading.runs.length === 1 && !heading.anchor &&
          action?.kind === 'link' && !action.download) {
        const title = heading.runs[0];
        if (title.text.trim() && (!title.href || targetKey(title.href) === targetKey(action.href))) {
          messageHref = action.href;
          children.splice(children.indexOf(action), 1);
        } else if (caseUpdate && title.href && !title.external && title.text.trim() && target.href === action.href) {
          // The title opened a generic case list but the explicit action names a detail.
          // Keep both real URLs: promote the detail and retain the original title link.
          messageHref = action.href;
          action.href = title.href;
          action.label = new URL(title.href, FORUM_ORIGIN).pathname === '/account' ? '处置与申诉' : title.text;
          title.href = messageHref;
        }
      }
      if (caseUpdate && !detail && !messageHref && !target.action) messageHref = target.href;
      if (row.messageId && noticeInbox) {
        noticeInbox.items.push({
          ...row, id: noticeInbox.kind + ':' + row.messageId, time,
          title: target.title || page.title, caseUpdate, body: text(node.querySelector('.o-message-body')),
          href: messageHref || (caseUpdate && target.href) || (heading.kind === 'heading' && heading.runs[0]?.href) || sourcePath,
        });
      }
      return [{ key: key(), kind: 'group', children, anchor, message: { ...row, caseUpdate, time, href: messageHref, detail } }];
    }
    if (node.matches('ul,ol')) return [{ key: key(), kind: 'list', children, anchor }];
    if (node.matches('li,article,section,.panel,.w-card,.o-ranks-card,.o-event-hero,.o-pf-hero')) return [{ key: key(), kind: 'group', children, anchor }];
    return children;
  }
  if (pageUrl.pathname === '/wardrobe') {
    const wardrobe = parseWardrobe(main, element => walk(element));
    if (wardrobe) page.nodes = [{ key: key(), kind: 'wardrobe', data: wardrobe }];
  }
  if (isLeaderboard && main.matches('.o-home-ranks')) {
    const panels = Array.from(main.children);
    const titles = panels.map(panel => panel.querySelector('.o-rank-head h2'));
    if (panels.length > 1 && panels.every(panel => panel.matches('.o-rank-panel')) &&
        titles.every(title => text(title) && !title?.querySelector('a,img,button,form,input,select,textarea'))) {
      const tabs = panels.map((panel, index) => {
        ignored.add(titles[index]!);
        return { label: text(titles[index]), children: Array.from(panel.childNodes).flatMap(child => walk(child)) };
      });
      page.nodes = [{ key: key(), kind: 'tabs', label: page.title, tabs }];
    }
  }
  if (!page.nodes.length) page.nodes = Array.from(main.childNodes).flatMap((node) => walk(node));
  if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/user') {
    const statistics = new Map<string, AppNavigationItem[]>();
    const collect = (nodes: AppPageNode[]) => {
      for (const node of nodes) {
        if (node.kind === 'navigation' && node.variant === 'statistics') for (const item of node.items) if (item.href) { const target = targetKey(item.href); statistics.set(target, [...(statistics.get(target) || []), item]); }
        if ('children' in node) collect(node.children);
        else if (node.kind === 'tabs') node.tabs.forEach(tab => collect(tab.children));
        if (node.kind === 'metric-list') node.entries.forEach(entry => collect(entry.children));
      }
    };
    collect(page.nodes);
    const compact = (nodes: AppPageNode[]): AppPageNode[] => nodes.flatMap(node => {
      const current = node.kind === 'metric-list' ? { ...node, entries: node.entries.map(entry => ({ ...entry, children: compact(entry.children) })), children: compact(node.children) } : 'children' in node ? { ...node, children: compact(node.children) } : node.kind === 'tabs' ? { ...node, tabs: node.tabs.map(tab => ({ ...tab, children: compact(tab.children) })) } : node;
      if (current.kind !== 'navigation' || current.variant !== 'profile-tabs') return [current];
      const items = current.items.filter(item => {
        const represented = item.href ? statistics.get(targetKey(item.href))?.find(stat => Boolean(stat.disabled) === Boolean(item.disabled)) : undefined;
        if (!represented) return true;
        if (item.current) represented.current = true;
        return false;
      });
      return items.length ? [{ ...current, items }] : current.children;
    });
    page.nodes = compact(page.nodes);
  }
  if (new URL(sourcePath, FORUM_ORIGIN).pathname === '/register' && page.forms.some((form) => form.reason?.includes('专用确认流程'))) page.nodes.unshift({ key: 'app-registration-entry', kind: 'link', label: '进入 App 注册与申请查询', href: sourcePath });
  if (noticeInbox?.items.length) secret.noticeInbox = noticeInbox;
  if (page.nodes.length) page.status = 'ready';
  else page.issues.push('正文格式暂未识别，刷新后仍无内容时请反馈当前入口。');
  return page;
}

async function timed<T>(signal: AbortSignal | undefined, work: (signal: AbortSignal) => Promise<T>, timeout = 25000): Promise<T> {
  const controller = new AbortController(), abort = () => controller.abort();
  if (signal?.aborted) controller.abort(); signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, timeout);
  try { return await work(controller.signal); } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
export async function loadAppPage(path: string, signal?: AbortSignal): Promise<AppPageData> {
  const sourcePath = appPagePath(path);
  try {
    return await timed(signal, async (requestSignal) => {
      const response = await fetch(requestPath(sourcePath), { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', signal: requestSignal, headers: { Accept: 'text/html' } });
      if (response.status === 401) return { status: 'login_required', sourcePath, title: '登录后继续', nodes: [], forms: [], issues: [] };
      if ([403, 404, 410].includes(response.status)) throw new AppPageError('页面已不可用或当前账号没有访问权限。');
      if (!response.ok) throw new AppPageError(`页面读取失败（${response.status}），请稍后重试。`, 'network');
      if (!response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new AppPageError('此入口返回了文件或未知数据，请从附件下载按钮重试。');
      const html = await response.text(); if (html.length > 5_000_000) throw new AppPageError('页面数据较大，请缩小筛选范围后重试。');
      return parseAppPage(html, sourcePath);
    });
  } catch (error) { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); if (error instanceof AppPageError) throw error; throw new AppPageError('连接中断或超时，请稍后重新读取页面。', 'network'); }
}
export function refreshAppPageCaptcha(page: AppPageData, formKey: string): AppPageData {
  const secret = secrets.get(page), descriptor = secret?.forms.get(formKey), model = page.forms.find((form) => form.key === formKey);
  if (!secret || !descriptor?.captchaRefresh || !model?.captcha) throw new AppPageError('当前表单未提供验证码刷新入口。');
  const url = new URL(descriptor.captchaRefresh, FORUM_ORIGIN);
  if (value(descriptor.entries, 'captcha_id') !== undefined) { const challenge = Array.from(crypto.getRandomValues(new Uint8Array(16)), (number) => number.toString(16).padStart(2, '0')).join(''); set(descriptor.entries, 'captcha_id', challenge); url.searchParams.set('challenge', challenge); }
  url.searchParams.set('r', String(Date.now()));
  const updated = { ...page, forms: page.forms.map((form) => form.key === formKey ? { ...form, captcha: { ...form.captcha!, src: requestPath(url.href) } } : form) };
  secrets.set(updated, secret); return updated;
}
export async function submitAppPageForm(page: AppPageData, formKey: string, values: AppPageValues, buttonKey: string, options: { confirmed?: boolean; signal?: AbortSignal } = {}): Promise<AppPageSubmitResult> {
  const secret = secrets.get(page), descriptor = secret?.forms.get(formKey), button = descriptor?.buttons[buttonKey];
  const model = page.forms.find((form) => form.key === formKey)?.buttons.find((item) => item.key === buttonKey);
  if (!secret || !descriptor || !button || secret.stale.has(formKey)) throw new AppPageError('操作上下文已变化，请刷新后核对结果。', 'expired', true);
  if (secret.busy) throw new AppPageError('上一项操作尚未完成，请稍候。', 'busy');
  if (secret.retryAt > Date.now()) throw new AppPageError('操作较频繁，请稍后重试。', 'rate_limited', false, Math.ceil((secret.retryAt - Date.now()) / 1000));
  if (descriptor.protocol === 'unsupported' || model?.disabled || button.disabled) throw new AppPageError(model?.reason || button.reason || '该操作暂时不可用，请刷新后重试。');
  if (button.confirmation && !options.confirmed) throw new AppPageError('请先核对并确认这项操作。', 'invalid_input');
  const entries = descriptor.entries.map((field) => ({ ...field }));
  if (Object.keys(values).some((name) => !descriptor.fields.some((field) => field.name === name && !field.disabled))) throw new AppPageError('表单包含页面未提供的字段。', 'invalid_input');
  const files: Array<{ name: string; file: File }> = [];
  for (const field of descriptor.fields) {
    if (field.disabled) continue;
    let input = values[field.name] ?? field.initial;
    if (field.name === 'content' && ['feedback-create', 'feedback-reply'].includes(descriptor.protocol) && typeof input === 'string') { input = input.trim(); if (descriptor.protocol === 'feedback-create' && input.length < 2) throw new AppPageError('请至少输入 2 个字的建议。', 'invalid_input'); }
    if (field.readOnly && JSON.stringify(input) !== JSON.stringify(field.initial)) throw new AppPageError(`${field.label}不能在当前页面修改。`, 'invalid_input');
    if (field.type === 'file') {
      if (!Array.isArray(input) || input.some((item) => !(item instanceof File))) { if (field.required) throw new AppPageError(`请选择${field.label}。`, 'invalid_input'); continue; }
      if (field.required && !input.length) throw new AppPageError(`请选择${field.label}。`, 'invalid_input');
      if (!field.multiple && input.length > 1) throw new AppPageError(`${field.label}只能选择一个文件。`, 'invalid_input');
      for (const file of input as File[]) files.push({ name: field.name, file });
      continue;
    }
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].name === field.name) entries.splice(i, 1);
    if (field.type === 'checkbox' || field.type === 'radio') { if (input === true) entries.push({ name: field.name, value: descriptor.checkedValues[field.name] || 'on' }); else if (field.required) throw new AppPageError(`请确认${field.label}。`, 'invalid_input'); continue; }
    const data = Array.isArray(input) ? input : [input];
    if (data.some((item) => typeof item !== 'string')) throw new AppPageError(`${field.label}格式不正确。`, 'invalid_input');
    if (field.required && !data.some((item) => String(item).trim())) throw new AppPageError(`请填写${field.label}。`, 'invalid_input');
    for (const item of data as string[]) {
      if (field.maxLength !== undefined && item.length > field.maxLength || field.minLength !== undefined && item.length < field.minLength) throw new AppPageError(`${field.label}长度不符合当前页面要求。`, 'invalid_input');
      if (field.options && !field.options.some((option) => option.value === item && !option.disabled)) throw new AppPageError(`${field.label}选项已变化，请重新选择。`, 'invalid_input');
      entries.push({ name: field.name, value: item });
    }
  }
  if (descriptor.protocol === 'get') { const url = new URL(descriptor.endpoint, FORUM_ORIGIN); url.search = ''; for (const entry of entries) url.searchParams.append(entry.name, entry.value); if (button.name) url.searchParams.append(button.name, button.value || ''); return { kind: 'navigate', location: url.pathname + url.search }; }
  if (descriptor.protocol !== 'wardrobe' && (descriptor.csrfOverride || !value(entries, '_csrf'))) set(entries, '_csrf', secret.csrf);
  if (descriptor.protocol === 'html' && button.name) entries.push({ name: button.name, value: button.value || '' });
  const body = new FormData(); for (const entry of entries) body.append(entry.name, entry.value); for (const file of files) body.append(file.name, file.file);
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  secret.busy = true; let sent = false;
  try {
    return await timed(options.signal, async (signal) => {
      sent = true;
      const response = await fetch(requestPath(descriptor.endpoint), { method: 'POST', body, credentials: 'same-origin', mode: 'same-origin', redirect: descriptor.protocol === 'html' ? 'follow' : 'error', cache: 'no-store', signal, headers: { Accept: descriptor.protocol === 'html' ? 'text/html' : 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
      const contentType = response.headers.get('Content-Type')?.toLowerCase() || '';
      if (descriptor.protocol === 'html' && contentType.includes('text/html') && response.ok) {
        const html = await response.text(); if (html.length > 5_000_000) throw new AppPageError('服务器页面过大，操作结果尚未核对。', 'uncertain', true);
        const nextPath = response.url && !import.meta.env.DEV ? endpoint(response.url, page.sourcePath) : page.sourcePath;
        const document = new DOMParser().parseFromString(html, 'text/html');
        if (document.body.dataset.page === 'login') throw new AppPageError('登录状态已失效，请重新登录。', 'login_required', true);
        const next = parseAppPage(html, nextPath), error = text(document.querySelector('.alert-danger,.o-auth-error:not([hidden]),.o-settings-result.is-error'));
        const success = text(document.querySelector('.alert-success,.o-settings-result:not(.is-error)'));
        secret.stale.add(formKey);
        return { kind: 'page', page: next, error: Boolean(error), confirmed: Boolean(success), message: error || success || '服务器已返回新的页面内容，请核对处理结果。' };
      }
      let payload: Record<string, unknown> | undefined;
      if (contentType.includes('application/json')) { const raw = await response.text(); if (raw.length <= 2_000_000) { try { payload = object(JSON.parse(raw) as unknown); } catch { /* Keep an incomplete response unconfirmed. */ } } }
      if (!response.ok || payload?.ok === false || typeof payload?.error === 'string' && payload.error.trim()) {
        let message = typeof payload?.error === 'string' && payload.error.length <= 500 && response.status < 500 ? payload.error : '操作未获确认，请保留输入并刷新核对。';
        for (const field of entries) if (/csrf|token|operation|draft|nonce/.test(field.name) && field.value.length >= 8) message = message.split(field.value).join('••••');
        const reload = [401, 403, 409].includes(response.status) || response.status >= 500;
        const retry = Number(response.headers.get('Retry-After')); if (response.status === 429 && retry > 0 && retry <= 3600) secret.retryAt = Date.now() + retry * 1000;
        throw new AppPageError(message, response.status === 401 ? 'login_required' : response.status === 429 ? 'rate_limited' : reload ? 'expired' : 'invalid_input', reload, secret.retryAt > Date.now() ? Math.ceil((secret.retryAt - Date.now()) / 1000) : undefined);
      }
      if (!payload) throw new AppPageError('服务器未返回可核验结果，请保留输入并刷新，勿重复提交。', 'uncertain', true);
      if (descriptor.protocol === 'community' && value(entries, 'action') === 'report' && payload.ok !== true) {
        throw new AppPageError('举报结果尚未确认，请勿重复提交。', 'uncertain', true);
      }
      if (descriptor.protocol === 'daily-checkin' || descriptor.protocol === 'daily-makeup') {
        if (typeof payload.calendar !== 'string' || !Number.isSafeInteger(payload.streak) || descriptor.protocol === 'daily-checkin' && !Number.isSafeInteger(payload.xp)) throw new AppPageError('签到结果尚未完整确认，请刷新核对今日记录。', 'uncertain', true);
        secret.stale.add(formKey);
        return { kind: 'confirmed', message: typeof payload.message === 'string' ? payload.message : descriptor.protocol === 'daily-checkin' ? `签到已确认，连续 ${String(payload.streak)} 天` : '补签记录已确认。' };
      }
      if (descriptor.protocol === 'github' && payload.ok === true && typeof payload.authorize_url === 'string') { const url = new URL(payload.authorize_url); if (url.origin === 'https://github.com' && url.pathname === '/login/oauth/authorize' && !url.username && !url.password) return { kind: 'authorize', location: url.href }; throw new AppPageError('GitHub 授权地址未通过核对，请刷新表单。', 'uncertain', true); }
      if (descriptor.protocol === 'github-unlink' && (payload.ok !== true || typeof payload.location !== 'string' ||
          !['/setup', '/setup#github-account', '/login', '/github', '/'].includes(payload.location))) {
        throw new AppPageError('解绑结果尚未确认，请刷新账号状态。', 'uncertain', true);
      }
      let location: string | undefined;
      const returned = descriptor.protocol === 'checkout' ? payload.redirect : payload.location || payload.redirect;
      if (typeof returned === 'string') { try { location = endpoint(returned, page.sourcePath) + new URL(returned, FORUM_ORIGIN).hash; } catch { throw new AppPageError('返回地址不属于本社区，请刷新核对操作结果。', 'uncertain', true); } }
      if (descriptor.protocol === 'wardrobe' && (payload.ok !== true || typeof payload.location !== 'string' ||
          !payload.location.trim() || !location || new URL(location, FORUM_ORIGIN).pathname !== '/wardrobe')) {
        throw new AppPageError('服务器未返回此操作所需的确认数据，请刷新核对。', 'uncertain', true);
      }
      if (descriptor.protocol === 'checkout' && !(payload.ok === true && location && /^\/attachment\?id=[a-f0-9]{32}(?:&(?:ready|review|dl)=1)*$/.test(location))) throw new AppPageError('附件确认结果未能核验，请刷新附件信息。', 'uncertain', true);
      if (descriptor.protocol === 'settings' && payload.ok !== true || descriptor.protocol === 'feedback-vote' && !(typeof payload.voted === 'boolean' && Number.isSafeInteger(payload.votes_count)) || descriptor.protocol === 'feedback-create' && !object(payload.item) || descriptor.protocol === 'feedback-reply' && !object(payload.reply)) throw new AppPageError('服务器未返回此操作所需的确认数据，请刷新核对。', 'uncertain', true);
      if (descriptor.protocol === 'feedback-status') {
        if (typeof payload.status !== 'string' || payload.status !== value(entries, 'status') || typeof payload.label !== 'string') throw new AppPageError('建议状态未获确认，请刷新核对。', 'uncertain', true);
        secret.stale.add(formKey); return { kind: 'confirmed', message: typeof payload.message === 'string' ? payload.message : payload.label || '建议状态已更新。' };
      }
      const details = Array.isArray(payload.codes) && payload.codes.every((code) => typeof code === 'string') ? (payload.codes as string[]).slice(0, 200) : typeof payload.code === 'string' && payload.code.length <= 300 ? [payload.code] : undefined;
      const message = typeof payload.message === 'string' && payload.message.trim() && payload.message.length <= 500 ? payload.message : undefined;
      if (!(payload.ok === true || location || message || details?.length || typeof payload.active === 'boolean' || descriptor.protocol === 'feedback-vote' || descriptor.protocol === 'feedback-create' || descriptor.protocol === 'feedback-reply')) throw new AppPageError('提交结果暂未确认，请先刷新核对，避免重复操作。', 'uncertain', true);
      secret.stale.add(formKey);
      return { kind: 'confirmed', message: message || '服务器已确认操作结果。', location, details };
    }, descriptor.protocol === 'wardrobe' ? 25000 : files.length ? 45000 : 30000);
  } catch (error) {
    if (error instanceof AppPageError) { if (error.requiresReload) secret.stale.add(formKey); throw error; }
    if (sent) secret.stale.add(formKey);
    throw new AppPageError('请求中断，结果尚未确认。输入已保留，请先刷新核对，勿重复提交。', sent ? 'uncertain' : 'network', sent);
  } finally { secret.busy = false; }
}

export async function loadAppPageCalendar(page: AppPageData, calendarKey: string, signal?: AbortSignal): Promise<AppPageDiscussion> {
  const secret = secrets.get(page), month = secret?.calendars.get(calendarKey);
  if (!secret || !month || !csrfValid(secret.csrf)) throw new AppPageError('当前页面没有提供该月份的日历上下文，请刷新。');
  return timed(signal, async (requestSignal) => {
    const body = new FormData(); body.set('_csrf', secret.csrf); body.set('action', 'daily_calendar'); body.set('month', month);
    const response = await fetch(requestPath('/actions/community'), { method: 'POST', body, credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: requestSignal, headers: { Accept: 'application/json' } });
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) throw new AppPageError('日历读取失败，请稍后重试。', response.status === 401 ? 'login_required' : 'network');
    const payload = object(await response.json() as unknown);
    if (typeof payload?.html !== 'string' || payload.html.length > 1_000_000) throw new AppPageError('返回的日历格式未识别，请刷新签到数据。');
    const document = new DOMParser().parseFromString('<html><head></head><body><main></main></body></html>', 'text/html');
    const meta = document.createElement('meta'); meta.name = 'csrf-token'; meta.content = secret.csrf; document.head.append(meta);
    document.querySelector('main')!.innerHTML = payload.html;
    const parsed = parseAppPage(document.documentElement.outerHTML, '/account?view=app-calendar');
    if (parsed.status !== 'ready') throw new AppPageError('没有读取到签到日历，请重试。', 'network');
    const childSecret = secrets.get(parsed)!;
    const formMap = new Map<string, string>();
    const forms = parsed.forms.map((form) => {
      const key = `calendar-${month}-${form.key}`, descriptor = childSecret.forms.get(form.key)!;
      formMap.set(form.key, key);
      const buttons: Descriptor['buttons'] = {};
      const model = { ...form, key, buttons: form.buttons.map((button, index) => { const next = `${key}-submit-${index}`; buttons[next] = descriptor.buttons[button.key]; return { ...button, key: next }; }) };
      secret.forms.set(key, { ...descriptor, buttons }); return model;
    });
    childSecret.calendars.forEach((value, key) => secret.calendars.set(key, value));
    const remap = (node: AppPageNode): AppPageNode => node.kind === 'form' ? { ...node, formKey: formMap.get(node.formKey)! } : node.kind === 'metric-list' ? { ...node, entries: node.entries.map(entry => ({ ...entry, children: entry.children.map(remap) })), children: node.children.map(remap) } : 'children' in node ? { ...node, children: node.children.map(remap) } : node.kind === 'tabs' ? { ...node, tabs: node.tabs.map((tab) => ({ ...tab, children: tab.children.map(remap) })) } : node;
    return { nodes: parsed.nodes.map(remap), forms };
  }, 15000);
}

export async function loadAppPageDiscussion(page: AppPageData, discussionKey: string, signal?: AbortSignal): Promise<AppPageDiscussion> {
  const secret = secrets.get(page), discussion = secret?.discussions.get(discussionKey);
  if (!secret || !discussion) throw new AppPageError('讨论对象已变化，请刷新意见箱。');
  return timed(signal, async (requestSignal) => {
    const response = await fetch(requestPath('/?ajax=feedback_replies&id=' + encodeURIComponent(discussion.itemId)), { credentials: 'same-origin', cache: 'no-store', signal: requestSignal, headers: { Accept: 'application/json' } });
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) throw new AppPageError('讨论读取失败，请重试。', 'network');
    const result = object(await response.json() as unknown);
    if (!Array.isArray(result?.replies)) throw new AppPageError('讨论数据格式尚未识别，请刷新后重试。');
    const nodes: AppPageNode[] = [], forms: AppPageForm[] = [];
    const replyIds = new Set<string>();
    const targetOptions = [{ value: '', label: '回复这条建议', disabled: false }];
    for (const raw of result.replies) {
      const reply = object(raw); if (!reply || typeof reply.content !== 'string' || typeof reply.author_name !== 'string') throw new AppPageError('讨论内容未能完整读取，请重试。');
      const id = String(reply.id);
      // Never attach a reply shortcut to an ambiguous or rounded target.
      if (!positiveId(id) || (typeof reply.id !== 'string' && !Number.isSafeInteger(reply.id)) || replyIds.has(id)) throw new AppPageError('讨论对象已变化，请刷新讨论后重试。');
      replyIds.add(id);
      targetOptions.push({ value: id, label: '回复 ' + reply.author_name, disabled: false });
      const author = typeof reply.author_url === 'string' ? href(reply.author_url, page.sourcePath) : undefined;
      const children: AppPageNode[] = [{ key: `reply-author-${id}`, kind: 'text', runs: [{ text: reply.author_name, ...(author || {}), strong: true }, { text: typeof reply.created_label === 'string' ? ` · ${reply.created_label}` : '' }] }, { key: `reply-body-${id}`, kind: 'text', runs: [{ text: reply.content }] }];
      if (typeof reply.reply_to_name === 'string' && reply.reply_to_name.trim()) {
        children.splice(1, 0, { key: 'reply-target-' + id, kind: 'text', runs: [{ text: '回复 @' + reply.reply_to_name.trim(), strong: true }] });
      }
      if (reply.can_delete === true) {
        const key = `feedback-reply-delete-${id}`, buttonKey = `${key}-submit-0`, confirmation = '删除这条讨论回复？删除后无法恢复。';
        secret.forms.set(key, { protocol: 'feedback-reply-delete', endpoint: '/actions/community', entries: [{ name: 'action', value: 'feedback_reply_delete' }, { name: 'id', value: id }], fields: [], buttons: { [buttonKey]: { confirmation } }, csrfOverride: true, checkedValues: {} });
        forms.push({ key, title: '删除讨论回复', fields: [], buttons: [{ key: buttonKey, label: '删除回复', disabled: false, confirmation }] }); children.push({ key: `reply-delete-${id}`, kind: 'form', formKey: key });
      }
      nodes.push({ key: 'reply-' + id, kind: 'group', children, feedbackReply: {
        id, author: reply.author_name, op: reply.is_op === true,
        role: reply.role_key && typeof reply.role_label === 'string' ? reply.role_label.trim() : undefined,
      } });
    }
    if (!nodes.length) nodes.push({ key: 'discussion-empty', kind: 'text', runs: [{ text: '还没有讨论。' }] });
    if (discussion.loggedIn && csrfValid(secret.csrf)) {
      const key = `feedback-reply-${discussion.itemId}`, buttonKey = `${key}-submit-0`;
      const field: AppPageField = { name: 'content', label: '回复建议', type: 'textarea', initial: '', required: true, disabled: false, readOnly: false, maxLength: 300 };
      const target: AppPageField = { name: 'reply_to_id', label: '回复对象', type: 'select', initial: '', options: targetOptions, required: false, disabled: false, readOnly: false };
      secret.forms.set(key, { protocol: 'feedback-reply', endpoint: '/actions/community', entries: [{ name: 'action', value: 'feedback_reply_create' }, { name: 'item_id', value: discussion.itemId }], fields: [target, field], buttons: { [buttonKey]: {} }, csrfOverride: true, checkedValues: {} });
      forms.push({ key, title: '参与讨论', fields: [target, field], buttons: [{ key: buttonKey, label: '发送回复', disabled: false }] }); nodes.push({ key: `reply-compose-${key}`, kind: 'form', formKey: key });
      return { nodes, forms, composerKey: key };
    }
    nodes.push({ key: 'discussion-login', kind: 'link', label: '登录后参与讨论', href: '/login' });
    return { nodes, forms };
  });
}
