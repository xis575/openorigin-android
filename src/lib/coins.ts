import { FORUM_ORIGIN, forumUrl } from './native';

export type CoinErrorCode = 'confirmation_required' | 'login_required' | 'unavailable' | 'invalid_input' | 'context_expired' | 'busy' | 'insufficient_balance' | 'conflict' | 'permission_denied' | 'rate_limited' | 'uncertain' | 'network';
export class CoinError extends Error {
  readonly code: CoinErrorCode;
  readonly requiresReload: boolean;
  readonly retryAfter?: number;
  readonly serverCode?: string;
  constructor(message: string, code: CoinErrorCode, requiresReload = false, details: { retryAfter?: number; serverCode?: string } = {}) {
    super(message); this.name = 'CoinError'; this.code = code; this.requiresReload = requiresReload;
    this.retryAfter = details.retryAfter; this.serverCode = details.serverCode;
  }
}
export interface CoinContext {
  status: 'ready' | 'login_required' | 'unsupported';
  sourcePath: string; topicId: string;
  mode: 'guest' | 'member' | 'author' | 'locked' | 'unavailable';
  authenticated: boolean; locked: boolean; enabled: boolean; reason?: string;
  balance?: number; myCoins: number; totalCoins: number; tipperCount: number; distribution: Record<string, number>;
}
export interface ZipUnlockContext {
  status: 'ready' | 'login_required' | 'unsupported'; sourcePath: string; href: string;
  fileName: string; fileSize: string; cost: number; balance?: number; enabled: boolean; reason?: string; unlocked: boolean;
}
export interface CoinSubmitOptions { confirmed?: boolean; signal?: AbortSignal }
export interface CoinResult { status: 'confirmed'; context: CoinContext; balance: number; message: string; growth?: unknown }
export interface ZipUnlockResult { status: 'confirmed'; context: ZipUnlockContext; balance: number; downloadPath: string; message: string }
interface Resource { epoch: number; busy: boolean }
interface Secret<T> { csrf: string; view: T; resource: Resource; epoch: number; stale: boolean; version?: string; receipt?: ZipUnlockResult }
const coinSecrets = new WeakMap<CoinContext, Secret<CoinContext>>();
const zipSecrets = new WeakMap<ZipUnlockContext, Secret<ZipUnlockContext>>();
const resources = new Map<string, Resource>();
const record = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const amount = (value: unknown): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const integer = (value: string | null | undefined): number | undefined => value !== null && value !== undefined && /^\d+$/.test(value) ? amount(Number(value)) : undefined;
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const validCsrf = (value: string) => value.length >= 8 && value.length <= 4096 && !/[\r\n\0]/.test(value) && !value.includes('[REDACTED]');
function resource(key: string): Resource { let current = resources.get(key); if (!current) { current = { epoch: 0, busy: false }; resources.set(key, current); } return current; }
function localPath(value: string, base = '/'): string {
  try { const url = new URL(value, new URL(base, FORUM_ORIGIN)); forumUrl(url.href); return url.pathname + url.search + url.hash; }
  catch { throw new CoinError('链接不属于论坛。', 'invalid_input'); }
}
function topicPath(path: string): string {
  const result = localPath(path), url = new URL(result, FORUM_ORIGIN);
  if (url.pathname !== '/msg' || url.searchParams.getAll('id').length !== 1 || !/^[1-9]\d*$/.test(url.searchParams.get('id') || '')) throw new CoinError('帖子链接无效。', 'invalid_input');
  return result;
}
function requestPath(path: string): string { const url = new URL(localPath(path), FORUM_ORIGIN); return (import.meta.env.DEV ? '/forum' : '') + url.pathname + url.search; }
function readBalance(doc: Document, box?: HTMLElement | null): number | undefined {
  const raw = box?.getAttribute('data-user-balance');
  if (raw !== null && raw !== undefined) return integer(raw);
  const value = text(doc.querySelector('[data-ob-balance]'));
  return /^(?:\d+|\d{1,3}(?:[,，]\d{3})+)$/.test(value) ? integer(value.replace(/[,，]/g, '')) : undefined;
}
function registerCoin(view: CoinContext, csrf: string, version: string | undefined, current = resource(`topic:${view.topicId}`)): CoinContext {
  coinSecrets.set(view, { csrf, version, view: { ...view, distribution: { ...view.distribution } }, resource: current, epoch: current.epoch, stale: false });
  return view;
}
export function parseCoinContext(html: string, path: string): CoinContext {
  const sourcePath = topicPath(path), topicId = new URL(sourcePath, FORUM_ORIGIN).searchParams.get('id')!;
  const doc = new DOMParser().parseFromString(html, 'text/html'), box = doc.querySelector<HTMLElement>('[data-topic-coin]');
  const csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  const guest = box?.dataset.mode === 'guest' || (!box && Boolean(doc.querySelector('form[action="/actions/login"], .o-header-actions .o-login')));
  const locked = Boolean(doc.querySelector('.o-op-card .o-locked-content, .o-op-card .o-guest-gate, .o-ui-post-card .o-locked-content, .o-ui-post-card .o-guest-gate'));
  const declared = box?.dataset.mode;
  const mode: CoinContext['mode'] = guest ? 'guest' : locked ? 'locked' : declared === 'member' || declared === 'author' ? declared : 'unavailable';
  const my = integer(box?.dataset.myCoins), total = integer(box?.dataset.totalCoins), count = integer(box?.dataset.tipperCount), balance = readBalance(doc, box);
  const version = box?.dataset.visibility;
  const valid = Boolean(box && box.dataset.topic === topicId && version && /^\d+$/.test(version) && validCsrf(csrf) && my !== undefined && my <= 2 && total !== undefined && count !== undefined && balance !== undefined);
  const distribution: Record<string, number> = {};
  for (const row of box?.querySelectorAll<HTMLElement>('[data-ob-bar]') || []) {
    const key = row.dataset.obBar, value = text(row.querySelector('.o-ob-bar-cnt'));
    const match = value.match(/^(\d+)(?:\s*人)?$/);
    if (key && ['1', '2'].includes(key) && match && integer(match[1]) !== undefined) distribution[key] = Number(match[1]);
  }
  const enabled = valid && mode === 'member' && my! < 2;
  const reason = guest ? '登录后可投币' : locked ? '当前帖子正文尚未开放，暂不可投币' : mode === 'author' ? '不能给自己的帖子投币' : my === 2 ? '本帖已投满 2 O币' : !valid ? '投币上下文缺失或已变化，请刷新核对' : mode !== 'member' ? '当前帖子暂不可投币' : undefined;
  return registerCoin({ status: guest ? 'login_required' : box ? 'ready' : 'unsupported', sourcePath, topicId, mode, authenticated: mode === 'member' || mode === 'author' || Boolean(doc.querySelector('.o-account')), locked, enabled, ...(reason ? { reason } : {}), ...(balance !== undefined ? { balance } : {}), myCoins: my ?? 0, totalCoins: total ?? 0, tipperCount: count ?? 0, distribution }, csrf, version);
}
async function timed<T>(signal: AbortSignal | undefined, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController(), abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, 20_000);
  try { return await task(controller.signal); } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
async function loadHtml(path: string, signal?: AbortSignal): Promise<string> {
  try {
    return await timed(signal, async current => {
      const response = await fetch(requestPath(path), { signal: current, credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', headers: { Accept: 'text/html' } });
      if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new CoinError('暂时无法读取最新 O币状态。', response.status === 401 ? 'login_required' : 'network');
      const html = await response.text();
      if (html.length > 4_000_000) throw new CoinError('页面内容超过读取范围。', 'network');
      return html;
    });
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (error instanceof CoinError) throw error;
    throw new CoinError('连接中断，暂时无法读取 O币状态。', 'network');
  }
}
export async function loadCoinContext(path: string, signal?: AbortSignal): Promise<CoinContext> { const source = topicPath(path); return parseCoinContext(await loadHtml(source, signal), source); }
function attachmentPath(path: string, source: string, download = false): string {
  const result = localPath(path, source), url = new URL(result, FORUM_ORIGIN);
  if (url.pathname !== '/attachment' || url.searchParams.getAll('id').length !== 1 || !/^[a-f0-9]{32}$/i.test(url.searchParams.get('id') || '') || (download && (url.searchParams.getAll('dl').length !== 1 || url.searchParams.get('dl') !== '1'))) throw new CoinError('附件地址未能核验，请刷新附件状态。', 'context_expired', true);
  return result;
}
function registerZip(view: ZipUnlockContext, csrf: string, current = resource(`zip:${new URL(view.href, FORUM_ORIGIN).searchParams.get('id')}`)): ZipUnlockContext {
  zipSecrets.set(view, { csrf, view: { ...view }, resource: current, epoch: current.epoch, stale: false }); return view;
}
export function parseZipUnlockContexts(html: string, path: string): ZipUnlockContext[] {
  const sourcePath = localPath(path), doc = new DOMParser().parseFromString(html, 'text/html');
  const csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  const balance = readBalance(doc, doc.querySelector<HTMLElement>('[data-topic-coin]'));
  const authenticated = Boolean(doc.querySelector('.o-account, meta[name="xp-member"], [data-topic-coin][data-mode="member"], [data-topic-coin][data-mode="author"]'));
  const guest = !authenticated || Boolean(doc.querySelector('[data-topic-coin][data-mode="guest"]'));
  const seen = new Set<string>();
  return Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[data-ob-zip-dl][href]')).flatMap(anchor => {
    let href: string;
    try { href = attachmentPath(anchor.getAttribute('href')!, sourcePath); } catch { return []; }
    if (seen.has(href)) return []; seen.add(href);
    const cost = integer(anchor.dataset.cost);
    const enabled = !guest && validCsrf(csrf) && cost !== undefined && (cost === 0 || balance !== undefined) && !anchor.hasAttribute('disabled') && anchor.getAttribute('aria-disabled') !== 'true';
    const reason = guest ? '登录后可解锁附件' : !enabled ? '附件费用或校验上下文缺失，请刷新核对' : undefined;
    return [registerZip({ status: guest ? 'login_required' : 'ready', sourcePath, href, fileName: anchor.dataset.fileName || text(anchor.closest('.o-attach-card')?.querySelector('.o-attach-name')) || '压缩包附件', fileSize: anchor.dataset.fileSize || '', cost: cost ?? 0, ...(balance !== undefined ? { balance } : {}), enabled, ...(reason ? { reason } : {}), unlocked: cost === 0 }, csrf)];
  });
}
export function parseZipUnlockContext(html: string, path: string, attachment?: string): ZipUnlockContext | undefined {
  const contexts = parseZipUnlockContexts(html, path);
  return attachment ? contexts.find(context => context.href === attachmentPath(attachment, path)) : contexts[0];
}
export async function loadZipUnlock(sourcePath: string, attachment: string, signal?: AbortSignal): Promise<ZipUnlockContext> {
  const source = localPath(sourcePath), target = attachmentPath(attachment, source);
  const context = parseZipUnlockContexts(await loadHtml(source, signal), source).find(item => item.href === target);
  if (!context) throw new CoinError('当前页面未提供此附件的解锁操作，请刷新核对。', 'context_expired', true);
  return context;
}
function validate<T extends { enabled: boolean; status: string; reason?: string }>(secret: Secret<T> | undefined, confirmed: boolean | undefined, signal?: AbortSignal): Secret<T> {
  if (!secret || secret.stale || secret.epoch !== secret.resource.epoch) throw new CoinError('请先重新读取最新状态，避免重复扣币。', 'context_expired', true);
  if (secret.resource.busy) throw new CoinError('上一项 O币操作尚未完成。', 'busy');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!secret.view.enabled) throw new CoinError(secret.view.reason || '当前操作不可用。', secret.view.status === 'login_required' ? 'login_required' : 'unavailable');
  if (confirmed !== true) throw new CoinError('请先核对数量、费用和余额，再确认操作。', 'confirmation_required');
  return secret;
}
function cleanMessage(value: unknown, fallback: string, csrf: string): string {
  return typeof value === 'string' && value.length <= 500 ? value.replace(/[\u0000-\u001F]/g, '').split(csrf).join('••••').trim() || fallback : fallback;
}
function responseError(status: number, payload: Record<string, unknown> | undefined, csrf: string, retry: string | null): CoinError {
  const serverCode = typeof payload?.code === 'string' && /^[a-z_\d-]{1,80}$/.test(payload.code) ? payload.code : undefined;
  const insufficient = serverCode !== undefined && /(?:insufficient|not_enough|balance_low)/.test(serverCode);
  const conflict = status === 409 || Boolean(serverCode && /conflict|stale|visibility_version/.test(serverCode));
  const code: CoinErrorCode = status === 401 ? 'login_required' : status === 403 ? 'permission_denied' : conflict ? 'conflict' : status === 429 ? 'rate_limited' : insufficient ? 'insufficient_balance' : status >= 500 ? 'uncertain' : 'unavailable';
  const seconds = Number(retry), retryAfter = status === 429 && Number.isInteger(seconds) && seconds > 0 && seconds <= 3600 ? seconds : undefined;
  return new CoinError(cleanMessage(status < 500 ? payload?.error : undefined, status === 409 ? '页面状态已变化，请刷新核对后再操作。' : status === 401 ? '请先登录。' : '操作结果尚未确认，请刷新核对，避免重复扣币。', csrf), code, true, { serverCode, retryAfter });
}
async function mutate<T, R>(secret: Secret<T>, path: string, fields: Record<string, string>, signal: AbortSignal | undefined, acknowledge: (payload: Record<string, unknown>) => R): Promise<R> {
  const body = new FormData(); body.set('_csrf', secret.csrf); body.set('operation_id', Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join(''));
  for (const [name, value] of Object.entries(fields)) body.set(name, value);
  secret.resource.busy = true; let sent = false;
  try {
    const result = await timed(signal, async current => {
      if (current.aborted) throw new DOMException('Aborted', 'AbortError');
      sent = true;
      const response = await fetch(requestPath(path), { method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }, body, signal: current });
      let payload: Record<string, unknown> | undefined;
      if (response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
        try { const raw = await response.text(); if (raw.length <= 1_000_000) payload = record(JSON.parse(raw) as unknown); } catch { /* An incomplete acknowledgement cannot authorize another charge. */ }
      }
      if (!response.ok || payload?.ok === false || (typeof payload?.error === 'string' && payload.error.trim())) throw responseError(response.ok ? 400 : response.status, payload, secret.csrf, response.headers.get('Retry-After'));
      if (!payload) throw new CoinError('服务器未返回可核验结果，请刷新核对。', 'uncertain', true);
      return acknowledge(payload);
    });
    return result;
  } catch (error) {
    if (error instanceof CoinError) throw error;
    if (!sent && signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    throw new CoinError('请求中断，扣币结果尚未确认。请刷新核对后再操作。', sent ? 'uncertain' : 'network', sent);
  } finally {
    secret.resource.busy = false;
    if (sent) { secret.stale = true; ++secret.resource.epoch; }
  }
}
export async function submitCoins(context: CoinContext, targetTotal: number, options: CoinSubmitOptions = {}): Promise<CoinResult> {
  const secret = validate(coinSecrets.get(context), options.confirmed, options.signal), view = secret.view;
  if (!Number.isInteger(targetTotal) || targetTotal < 1 || targetTotal > 2 || targetTotal <= view.myCoins) throw new CoinError('请选择大于已投数量且不超过 2 的累计投币数。', 'invalid_input');
  if (view.balance === undefined || view.balance < targetTotal - view.myCoins) throw new CoinError('可用 O币不足，请先核对钱包余额。', 'insufficient_balance');
  const raw = await mutate(secret, '/actions/community', { action: 'tip_topic', topic_id: view.topicId, coins: String(targetTotal), expected_visibility_version: secret.version! }, options.signal, payload => {
    const summary = record(payload.summary), balance = amount(payload.ob_balance), my = amount(summary?.my_coins), total = amount(summary?.total_coins), count = amount(summary?.tipper_count);
    if (balance === undefined || my !== targetTotal || total === undefined || total < my || count === undefined) throw new CoinError('服务器未返回完整投币确认，请刷新帖子与钱包核对。', 'uncertain', true);
    const distribution: Record<string, number> = {}, dist = record(summary?.dist);
    for (const key of ['1', '2']) { const value = amount(dist?.[key]); if (value !== undefined) distribution[key] = value; }
    return { payload, balance, my, total, count, distribution };
  });
  const next = registerCoin({ ...view, balance: raw.balance, myCoins: raw.my, totalCoins: raw.total, tipperCount: raw.count, distribution: raw.distribution, enabled: raw.my < 2, reason: raw.my >= 2 ? '本帖已投满 2 O币' : undefined }, secret.csrf, secret.version, secret.resource);
  return { status: 'confirmed', context: next, balance: raw.balance, message: cleanMessage(raw.payload.message, '投币成功', secret.csrf), ...(raw.payload.growth !== undefined ? { growth: raw.payload.growth } : {}) };
}
export async function submitZipUnlock(context: ZipUnlockContext, options: CoinSubmitOptions = {}): Promise<ZipUnlockResult> {
  const cached = zipSecrets.get(context)?.receipt;
  if (cached) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (options.confirmed !== true) throw new CoinError('请确认下载此附件。', 'confirmation_required');
    return { ...cached };
  }
  const secret = validate(zipSecrets.get(context), options.confirmed, options.signal), view = secret.view;
  if (view.cost > 0 && (view.balance === undefined || view.balance < view.cost)) throw new CoinError('可用 O币不足，暂不能解锁附件。', 'insufficient_balance');
  if (view.cost === 0 && view.balance !== undefined && new URL(view.href, FORUM_ORIGIN).searchParams.get('dl') === '1') {
    const downloadPath = attachmentPath(view.href, view.sourcePath, true);
    const result: ZipUnlockResult = { status: 'confirmed', context, balance: view.balance, downloadPath, message: '附件可免费下载' };
    secret.receipt = result; return result;
  }
  const raw = await mutate(secret, view.href, { expected_cost: String(view.cost) }, options.signal, payload => {
    const balance = amount(payload.ob_balance);
    if (payload.ok !== true || balance === undefined || typeof payload.dl_url !== 'string') throw new CoinError('附件解锁结果尚未确认，请刷新核对。', 'uncertain', true);
    let downloadPath: string;
    try { downloadPath = attachmentPath(payload.dl_url, view.sourcePath, true); } catch { throw new CoinError('服务器返回的下载地址未能核验，请刷新附件核对。', 'uncertain', true); }
    if (new URL(downloadPath, FORUM_ORIGIN).searchParams.get('id') !== new URL(view.href, FORUM_ORIGIN).searchParams.get('id')) throw new CoinError('下载地址与当前附件不一致，请刷新核对。', 'uncertain', true);
    return { balance, downloadPath, message: cleanMessage(payload.message, '附件已解锁', secret.csrf) };
  });
  const next = registerZip({ ...view, balance: raw.balance, cost: 0, enabled: true, unlocked: true, reason: '附件已解锁，可重复免费下载' }, secret.csrf, secret.resource);
  const result: ZipUnlockResult = { status: 'confirmed', context: next, ...raw };
  secret.receipt = result; zipSecrets.get(next)!.receipt = result;
  return result;
}
