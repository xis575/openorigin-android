import { FORUM_ORIGIN } from './native';

export const WALLET_PATH = '/account?view=wallet';
export interface WalletStat { label: string; value: string }
export interface WalletRule { name: string; description: string; amount: string; amountDescription: string; progress: string }
export interface WalletRuleGroup { title: string; description: string; rules: WalletRule[] }
export interface WalletEntry { delta: string; description: string; meta: string; path?: string }
export interface WalletData {
  balance: WalletStat;
  totals: WalletStat[];
  earn: WalletRuleGroup;
  spend: WalletRuleGroup;
  entries: WalletEntry[];
}
export class WalletError extends Error {
  readonly code: 'login_required' | 'network' | 'invalid_data' | 'timeout';
  constructor(message: string, code: WalletError['code']) { super(message); this.name = 'WalletError'; this.code = code; }
}
const MAX_HTML_LENGTH = 2_000_000;
const text = (node: Node | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const invalid = () => new WalletError('钱包数据暂未能完整读取，请刷新后重试。', 'invalid_data');
function required(node: Node | null | undefined): string { const value = text(node); if (!value) throw invalid(); return value; }
function withoutSmall(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  copy.querySelectorAll('small').forEach(item => item.remove());
  return required(copy);
}
function smallText(node: Element): string { return Array.from(node.querySelectorAll('small'), item => text(item)).filter(Boolean).join(' '); }
function ruleGroup(document: Document, selector: string): WalletRuleGroup {
  const section = document.querySelector(selector);
  if (!section || !section.querySelector('table tbody')) throw invalid();
  const rules = Array.from(section.querySelectorAll('table tbody tr'), row => {
    const cells = Array.from(row.children).filter(item => item.matches('th,td'));
    const name = cells[0], amount = row.querySelector('.o-xp-amount') || cells[1], progress = row.querySelector('.o-xp-progress') || cells[2];
    if (!name || !amount || !progress || cells.length !== 3) throw invalid();
    return { name: withoutSmall(name), description: smallText(name), amount: withoutSmall(amount), amountDescription: smallText(amount), progress: required(progress) };
  });
  return { title: required(section.querySelector('h3')), description: text(section.querySelector(':scope > p') || section.querySelector('p')), rules };
}
function entryPath(link: Element | null): string | undefined {
  const value = link?.getAttribute('href');
  if (!value || !value.trim()) return;
  try {
    const url = new URL(value, FORUM_ORIGIN + WALLET_PATH);
    if (url.origin !== FORUM_ORIGIN || url.username || url.password || url.pathname.startsWith('/actions/') || url.pathname.startsWith('/__openorigin_android__/') || url.pathname === '/logout') return;
    return url.pathname + url.search + url.hash;
  } catch { return; }
}
export function parseWallet(html: string): WalletData {
  if (html.length > MAX_HTML_LENGTH) throw new WalletError('钱包返回的数据较大，请稍后重试。', 'invalid_data');
  const document = new DOMParser().parseFromString(html, 'text/html');
  document.querySelectorAll('script,style,noscript,template,svg,[hidden],[aria-hidden="true"]').forEach(node => node.remove());
  if (document.body.dataset.page === 'login' || document.querySelector('form[data-auth-form][action="/actions/login"]')) throw new WalletError('请登录社区账号后查看钱包。', 'login_required');
  const stats = Array.from(document.querySelectorAll('.o-wallet-stats .o-growth-stat'));
  const balance = document.querySelector('.o-wallet-stats [data-ob-balance]');
  const balanceIndex = stats.findIndex(stat => Boolean(balance && stat.contains(balance)));
  if (stats.length !== 4 || balanceIndex < 0 || !balance) throw invalid();
  const values = stats.map(stat => ({ label: required(stat.querySelector('label,span')), value: required(stat.querySelector('strong')) }));
  const history = document.querySelector('#ob-ledger-history');
  if (!history) throw invalid();
  const entries = Array.from(history.querySelectorAll('.o-growth-entry'), entry => {
    const description = entry.querySelector('div p') || entry.querySelector('p');
    const path = entryPath(description?.querySelector('a[href]') || null);
    return { delta: required(entry.querySelector('.o-growth-delta')), description: required(description), meta: required(entry.querySelector('time')), ...(path ? { path } : {}) };
  });
  return {
    balance: { label: values[balanceIndex].label, value: required(balance) },
    totals: values.filter((_value, index) => index !== balanceIndex),
    earn: ruleGroup(document, '[aria-labelledby="ob-earn-heading"]'),
    spend: ruleGroup(document, '[aria-labelledby="ob-spend-heading"]'),
    entries,
  };
}
function redirectedToLogin(value: string): boolean {
  if (!value) return false;
  try { const path = new URL(value, FORUM_ORIGIN).pathname.replace(/^\/forum(?=\/)/, ''); return path === '/login' || path.startsWith('/login/'); }
  catch { return false; }
}
export async function loadWallet(signal?: AbortSignal): Promise<WalletData> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timedOut = false;
  const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + WALLET_PATH, { method: 'GET', credentials: 'include', cache: 'no-store', signal: controller.signal, headers: { Accept: 'text/html' } });
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (response.status === 401 || redirectedToLogin(response.url)) throw new WalletError('请登录社区账号后查看钱包。', 'login_required');
    if (!response.ok) throw new WalletError(`钱包读取失败（HTTP ${response.status}），请稍后重试。`, 'network');
    if (!response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw invalid();
    const html = await response.text();
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return parseWallet(html);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (timedOut) throw new WalletError('钱包读取超时，请检查网络后重试。', 'timeout');
    if (error instanceof WalletError) throw error;
    throw new WalletError('暂时无法连接社区钱包，请检查网络后重试。', 'network');
  } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
