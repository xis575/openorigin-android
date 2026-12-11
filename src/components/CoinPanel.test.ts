import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CoinPanel, { type CoinPanelProps } from './CoinPanel';
import { CoinError, submitCoins, type CoinContext, type CoinResult } from '../lib/coins';

vi.mock('../lib/coins', async original => ({ ...await original<typeof import('../lib/coins')>(), submitCoins: vi.fn() }));

let host: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();
function context(overrides: Partial<CoinContext> = {}): CoinContext {
  return { status: 'ready', sourcePath: '/msg?id=42', topicId: '42', mode: 'member', authenticated: true, locked: false, enabled: true, balance: 10, myCoins: 0, totalCoins: 7, tipperCount: 4, distribution: { '1': 1, '2': 3 }, ...overrides };
}
function result(previous: CoinContext, target = 1): CoinResult {
  const balance = previous.balance! - (target - previous.myCoins);
  return { status: 'confirmed', balance, message: '投币成功，感谢支持', context: context({ ...previous, balance, myCoins: target, totalCoins: previous.totalCoins + target - previous.myCoins, tipperCount: previous.tipperCount + (previous.myCoins ? 0 : 1), enabled: target < 2 }) };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset(); fetchMock.mockImplementation(() => { throw new Error('No real HTTP in coin panel UI tests'); });
  vi.mocked(submitCoins).mockReset();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  expect(fetchMock).not.toHaveBeenCalled(); vi.unstubAllGlobals();
});

async function mount(options: Partial<CoinPanelProps> = {}, updateContext = false) {
  const props: CoinPanelProps = { context: context(), onLogin: vi.fn(), onRefresh: vi.fn(), onUpdate: vi.fn(), onWallet: vi.fn(), onModalChange: vi.fn(), onBusyChange: vi.fn(), ...options };
  function Fixture() {
    const [current, setCurrent] = useState(props.context);
    return createElement(CoinPanel, { ...props, context: current, onUpdate: next => { props.onUpdate(next); if (updateContext) setCurrent(next); } });
  }
  await act(async () => root.render(updateContext ? createElement(Fixture) : createElement(CoinPanel, props)));
  return props;
}
function findButton(label: string) { return Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === label || item.getAttribute('aria-label') === label); }
function button(label: string) { const found = findButton(label); expect(found, `Expected button ${label}`).toBeDefined(); return found!; }
async function click(label: string) { await act(async () => button(label).click()); }
function modal() { return host.querySelector<HTMLElement>('[role="dialog"]'); }
async function back() {
  const event = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
  await act(async () => { window.dispatchEvent(event); }); return event;
}

describe('帖子投币确认与结果核对', () => {
  it('先展示汇总与可折叠分布，选择2枚会明确扣币与余额，确认之前不提交', async () => {
    await mount();
    expect(host.textContent).toContain('7 枚 O币'); expect(host.textContent).toContain('4 人');
    const details = host.querySelector('details')!;
    expect(details.open).toBe(false);
    await act(async () => details.querySelector('summary')!.click());
    expect(details.open).toBe(true); expect(details.textContent).toContain('投 2 枚'); expect(details.textContent).toContain('3 人');
    await click('投币支持');
    await act(async () => modal()!.querySelectorAll<HTMLButtonElement>('[aria-pressed]')[1].click());
    expect(modal()!.textContent).toContain('本次扣除2 O币');
    expect(modal()!.textContent).toContain('当前余额10 O币');
    expect(modal()!.textContent).toContain('投币后余额8 O币');
    expect(submitCoins).not.toHaveBeenCalled();
    await click('取消'); expect(modal()).toBeNull(); expect(submitCoins).not.toHaveBeenCalled();
  });

  it('确认按钮快速双击仅提交一次；提交中禁止关闭、系统返回与跳转，确认后更新余额', async () => {
    const initial = context(); const pending = deferred<CoinResult>();
    vi.mocked(submitCoins).mockReturnValueOnce(pending.promise);
    const props = await mount({ context: initial }, true);
    await click('投币支持');
    await act(async () => modal()!.querySelectorAll<HTMLButtonElement>('[aria-pressed]')[1].click());
    const confirm = button('确认投币，扣除 2 O币');
    await act(async () => { confirm.click(); confirm.click(); });
    expect(submitCoins).toHaveBeenCalledOnce();
    expect(submitCoins).toHaveBeenCalledWith(initial, 2, expect.objectContaining({ confirmed: true, signal: expect.any(AbortSignal) }));
    expect(props.onBusyChange).toHaveBeenLastCalledWith(true);
    expect(button('关闭投币确认').disabled).toBe(true);
    const event = await back(); expect(event.defaultPrevented).toBe(true); expect(event.ooHandledByScreen).toBe(true); expect(modal()).not.toBeNull();
    const navigate = new CustomEvent('openorigin:navigate', { cancelable: true, detail: { path: '/about' } });
    await act(async () => { window.dispatchEvent(navigate); }); expect(navigate.defaultPrevented).toBe(true);
    await act(async () => pending.resolve(result(initial, 2)));
    expect(modal()).toBeNull(); expect(props.onUpdate).toHaveBeenCalledOnce();
    expect(props.onBusyChange).toHaveBeenLastCalledWith(false); expect(props.onModalChange).toHaveBeenLastCalledWith(false);
    expect(host.textContent).toContain('余额 8'); expect(host.textContent).toContain('你已投满 2 枚');
    expect(findButton('投币支持')).toBeUndefined();
  });

  it('已投1枚时仅提供累计2枚，本次只扣1枚', async () => {
    const initial = context({ myCoins: 1 });
    vi.mocked(submitCoins).mockResolvedValueOnce(result(initial, 2));
    await mount({ context: initial }, true);
    await click('再投 1 枚');
    expect(modal()!.querySelectorAll('[aria-pressed]')).toHaveLength(1);
    expect(modal()!.textContent).toContain('累计 2 枚'); expect(modal()!.textContent).toContain('本次扣除1 O币');
    await click('确认投币，扣除 1 O币');
    expect(submitCoins).toHaveBeenCalledWith(initial, 2, expect.objectContaining({ confirmed: true }));
    expect(host.textContent).toContain('余额 9');
  });

  it('未展开确认框不抢返回，展开后一次返回只关闭确认框', async () => {
    const props = await mount();
    expect((await back()).defaultPrevented).toBe(false);
    await click('投币支持'); expect(props.onModalChange).toHaveBeenLastCalledWith(true);
    expect((await back()).defaultPrevented).toBe(true); expect(modal()).toBeNull();
    expect((await back()).defaultPrevented).toBe(false); expect(submitCoins).not.toHaveBeenCalled();
  });

  it('active=false或祖先隐藏时确认框不抢其他页面的系统返回', async () => {
    const props = await mount(); await click('投币支持');
    await act(async () => root.render(createElement(CoinPanel, { ...props, active: false })));
    expect(modal()).not.toBeNull(); expect((await back()).defaultPrevented).toBe(false);
    await act(async () => root.render(createElement(CoinPanel, { ...props })));
    expect(modal()).not.toBeNull(); host.setAttribute('inert', '');
    expect((await back()).defaultPrevented).toBe(false); expect(submitCoins).not.toHaveBeenCalled();
  });

  it('余额不足只引导查看钱包，不发起扣币', async () => {
    const props = await mount({ context: context({ balance: 0 }) }); await click('投币支持');
    expect(modal()!.textContent).toContain('O币余额不足'); expect(findButton('确认投币，扣除 1 O币')).toBeUndefined();
    await click('查看钱包'); expect(props.onWallet).toHaveBeenCalledOnce(); expect(modal()).toBeNull(); expect(submitCoins).not.toHaveBeenCalled();
  });

  it('余额未知先刷新核对，不推算或发起扣币', async () => {
    const props = await mount({ context: context({ balance: undefined }) }); await click('投币支持');
    expect(modal()!.textContent).toContain('当前余额待核对');
    expect(findButton('确认投币，扣除 1 O币')).toBeUndefined();
    await click('刷新核对'); expect(props.onRefresh).toHaveBeenCalledOnce(); expect(submitCoins).not.toHaveBeenCalled();
  });

  it.each(['uncertain', 'conflict', 'network'] as const)('%s结果必须刷新核对，关闭再打开也不能重复提交', async code => {
    vi.mocked(submitCoins).mockRejectedValueOnce(new CoinError('请核对最新结果', code, true));
    const props = await mount(); await click('投币支持'); await click('确认投币，扣除 1 O币');
    expect(modal()!.textContent).toContain('请核对最新结果');
    expect(findButton('确认投币，扣除 1 O币')).toBeUndefined();
    await click('取消'); expect(findButton('投币支持')).toBeUndefined();
    await click('重新核对投币信息'); expect(props.onRefresh).toHaveBeenCalledOnce(); expect(submitCoins).toHaveBeenCalledOnce();
  });

  it('服务器报告余额不足时保留钱包入口与刷新入口', async () => {
    vi.mocked(submitCoins).mockRejectedValueOnce(new CoinError('余额已变化', 'insufficient_balance', true));
    const props = await mount(); await click('投币支持'); await click('确认投币，扣除 1 O币');
    expect(findButton('查看钱包')).toBeDefined(); expect(findButton('刷新核对')).toBeDefined();
    await click('查看钱包'); expect(props.onWallet).toHaveBeenCalledOnce(); expect(submitCoins).toHaveBeenCalledOnce();
  });

  it('不确定结果只有取得新上下文才恢复；服务器已确认1枚时仅允许再追加1枚', async () => {
    vi.mocked(submitCoins).mockRejectedValueOnce(new CoinError('结果待核对', 'uncertain', true));
    const props = await mount(); await click('投币支持'); await click('确认投币，扣除 1 O币');
    await click('刷新核对'); expect(props.onRefresh).toHaveBeenCalledOnce();
    expect(findButton('投币支持')).toBeUndefined();
    const refreshed = context({ myCoins: 1, balance: 9 });
    await act(async () => root.render(createElement(CoinPanel, { ...props, context: refreshed })));
    await click('再投 1 枚'); expect(modal()!.textContent).toContain('本次扣除1 O币');
    vi.mocked(submitCoins).mockResolvedValueOnce(result(refreshed, 2));
    await click('确认投币，扣除 1 O币');
    expect(submitCoins).toHaveBeenLastCalledWith(refreshed, 2, expect.objectContaining({ confirmed: true }));
    expect(submitCoins).toHaveBeenCalledTimes(2);
  });

  it('游客在App内发起登录，不显示扣币确认', async () => {
    const props = await mount({ context: context({ status: 'login_required', mode: 'guest', authenticated: false, enabled: false, balance: undefined }) });
    await click('登录后投币'); expect(props.onLogin).toHaveBeenCalledOnce(); expect(modal()).toBeNull(); expect(submitCoins).not.toHaveBeenCalled();
  });

  it.each([['author', '不能给自己的帖子投币'], ['locked', '当前帖子正文尚未开放，暂不可投币']] as const)('%s展示真实限制原因，不提供可点击的投币按钮', async (mode, reason) => {
    await mount({ context: context({ mode, reason, enabled: false, locked: mode === 'locked' }) });
    expect(host.textContent).toContain(reason); expect(findButton('投币支持')).toBeUndefined(); expect(submitCoins).not.toHaveBeenCalled();
  });

  it('读取失败提供重读入口且不提交', async () => {
    const props = await mount({ context: null, error: '投币信息读取失败' });
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('投币信息读取失败');
    await click('重新核对投币信息'); expect(props.onRefresh).toHaveBeenCalledOnce(); expect(submitCoins).not.toHaveBeenCalled();
  });

  it('投币上下文不完整时展示原因并允许重新核对', async () => {
    const props = await mount({ context: context({ status: 'unsupported', mode: 'unavailable', enabled: false, reason: '投币上下文缺失，请刷新核对' }) });
    expect(host.textContent).toContain('投币上下文缺失，请刷新核对');
    expect(findButton('投币支持')).toBeUndefined();
    await click('重新核对投币信息'); expect(props.onRefresh).toHaveBeenCalledOnce(); expect(submitCoins).not.toHaveBeenCalled();
  });
});
