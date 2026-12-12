import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WalletPage, { type WalletPageProps } from './WalletPage';
import { walletFixture } from '../test-fixtures/wallet';

const fetchMock = vi.fn<typeof fetch>();
const onBack = vi.fn(), onLogin = vi.fn(), onNavigate = vi.fn();
let root: Root | null = null, host: HTMLDivElement;
let props: WalletPageProps;
const response = (html = walletFixture(), status = 200) => new Response(html, { status, headers: { 'Content-Type': 'text/html' } });
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockResolvedValue(response()); onBack.mockReset(); onLogin.mockReset(); onNavigate.mockReset();
  props = { onBack, onLogin, onNavigate, active: true }; host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { if (root) await act(async () => root!.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function render(next: Partial<WalletPageProps> = {}) { props = { ...props, ...next }; await act(async () => root!.render(createElement(WalletPage, props))); }
async function click(selector: string) { const button = host.querySelector<HTMLButtonElement>(selector); if (!button) throw Error('button missing: ' + selector); await act(async () => button.click()); }

describe('钱包原生样式与交互', () => {
  it('醒目显示服务端余额和三项累计，规则分段完整且不触发历史导航', async () => {
    const push = vi.spyOn(history, 'pushState'), back = vi.spyOn(history, 'back'); await render();
    expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('123.45'); expect(host.querySelectorAll('.oo-wallet-totals dd')).toHaveLength(3);
    expect(host.querySelectorAll('.oo-wallet-ledger > li')).toHaveLength(2);
    await click('[data-wallet-tab="rules"]'); expect(host.textContent).toContain('合成获取说明'); expect(host.querySelectorAll('.oo-wallet-rule')).toHaveLength(8); expect(host.textContent).toContain('获取附注 6'); expect(host.textContent).toContain('合成补充 6');
    expect(host.querySelectorAll('table')).toHaveLength(0); expect(push).not.toHaveBeenCalled(); expect(back).not.toHaveBeenCalled();
  });
  it('主题链接走App路由，返回按钮一次回调且不双重监听系统返回', async () => {
    await render(); await click('.oo-wallet-entry-link'); expect(onNavigate).toHaveBeenCalledWith('/msg?id=700001');
    await click('button[aria-label="返回"]'); expect(onBack).toHaveBeenCalledTimes(1);
    await act(async () => window.dispatchEvent(new Event('openorigin:back', { cancelable: true }))); expect(onBack).toHaveBeenCalledTimes(1);
  });
  it('加载与空明细均不伪造余额记录，加载时返回仍可用', async () => {
    let complete!: (value: Response) => void; fetchMock.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    await render(); expect(host.textContent).toContain('正在读取钱包'); expect(host.querySelector('.oo-wallet-balance')).toBeNull(); await click('button[aria-label="返回"]'); expect(onBack).toHaveBeenCalledTimes(1);
    await act(async () => complete(response(walletFixture({ empty: true })))); expect(host.textContent).toContain('暂时没有资金明细'); expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('123.45');
  });
  it('同一账户刷新期间保留现有余额节点，成功后再替换金额', async () => {
    await render();
    const balance = host.querySelector('.oo-wallet-balance strong');
    let complete!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    await click('button[aria-label="刷新钱包"]');
    expect(host.querySelector('.oo-wallet-balance strong')).toBe(balance);
    expect(balance?.textContent).toBe('123.45');
    await act(async () => complete(response(walletFixture({ balance: '456.78' }))));
    expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('456.78');
  });
  it('HTTP失败清空旧金额并能刷新重试，登录过期有明确入口', async () => {
    await render(); fetchMock.mockResolvedValueOnce(response('', 503)); await click('button[aria-label="刷新钱包"]');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('HTTP 503'); expect(host.querySelector('.oo-wallet-balance')).toBeNull(); expect(host.textContent).not.toContain('123.45');
    expect(host.querySelector('[aria-label="刷新钱包"]')).toBeNull();
    expect(host.querySelector('.oo-wallet-action')?.textContent).toBe('重新读取');
    fetchMock.mockResolvedValueOnce(response('', 401)); await click('.oo-wallet-action'); expect(host.textContent).toContain('登录后查看钱包'); await click('.oo-wallet-action'); expect(onLogin).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(response(walletFixture({ balance: '456.78' }))); await click('button[aria-label="刷新钱包"]'); expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('456.78');
  });
  it('只读响应确认后的刷新事件，不采用事件中的余额；后台恢复才请求', async () => {
    await render(); fetchMock.mockResolvedValueOnce(response(walletFixture({ balance: '222.22' })));
    await act(async () => window.dispatchEvent(new CustomEvent('openorigin:wallet-updated', { detail: { balance: 999999 } })));
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('222.22');
    await render({ active: false }); await act(async () => window.dispatchEvent(new Event('openorigin:wallet-updated'))); expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(response(walletFixture({ balance: '333.33' }))); await render({ active: true }); expect(fetchMock).toHaveBeenCalledTimes(3); expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('333.33');
  });
  it('离开时取消请求，晚到结果不覆盖新请求；规则分段支持键盘', async () => {
    let signal: AbortSignal | undefined, complete!: (value: Response) => void;
    fetchMock.mockImplementationOnce((_url, options) => { signal = options?.signal as AbortSignal; return new Promise(resolve => { complete = resolve; }); });
    await render(); await render({ active: false }); expect(signal?.aborted).toBe(true); await render({ active: true });
    await act(async () => complete(response(walletFixture({ balance: '999.99' })))); expect(host.querySelector('.oo-wallet-balance strong')?.textContent).toBe('123.45');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-wallet-tab="ledger"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    expect(host.querySelector('[data-wallet-tab="rules"]')?.getAttribute('aria-selected')).toBe('true');
  });
});
