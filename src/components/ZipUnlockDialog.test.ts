import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ZipUnlockDialog from './ZipUnlockDialog';
import { parseZipUnlockContexts } from '../lib/coins';
import { downloadForumFile } from '../lib/native';

vi.mock('../lib/native', async original => ({ ...await original<typeof import('../lib/native')>(), downloadForumFile: vi.fn() }));

const id = 'c'.repeat(32);
const href = `/attachment?id=${id}`;
const dl = `${href}&dl=1`;
const fetchMock = vi.fn<typeof fetch>();
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
let host: HTMLDivElement;
let root: Root;
function fixture(balance: number | undefined = 10, guest = false) {
  return `<meta name="csrf-token" content="fixture-only-zip-ui-csrf">${guest ? '' : '<details class="o-account"></details>'}
    ${balance === undefined ? '' : `<span data-ob-balance>${balance}</span>`}
    <a data-ob-zip-dl data-cost="1" data-file-name="fixture.zip" data-file-size="3 KB" href="${href}">解锁下载</a>`;
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset(); fetchMock.mockImplementation(async () => { throw new Error('Unexpected HTTP request in ZIP UI test'); });
  vi.mocked(downloadForumFile).mockReset();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function mount(markup = fixture(), active = true) {
  const context = parseZipUnlockContexts(markup, '/msg?id=4242')[0];
  expect(context).toBeDefined();
  const props = { context, active, onClose: vi.fn(), onLogin: vi.fn(), onWallet: vi.fn(), onReload: vi.fn(), onComplete: vi.fn(), onBusyChange: vi.fn() };
  await act(async () => root.render(createElement(ZipUnlockDialog, props))); return props;
}
function button(label: string) {
  const found = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === label || item.getAttribute('aria-label') === label);
  expect(found, label).toBeDefined(); return found!;
}
async function click(label: string) { await act(async () => button(label).click()); }
async function back() { const event = new Event('openorigin:back', { cancelable: true }); await act(async () => { window.dispatchEvent(event); }); return event; }

describe('真实附件解锁UI与扣币协议', () => {
  it.each(['取消', 'system-back'])('%s在确认之前只关闭，不发POST也不下载', async action => {
    const props = await mount();
    expect(host.textContent).toContain('本次费用1 O币'); expect(host.textContent).toContain('当前可用10 O币');
    expect(fetchMock).not.toHaveBeenCalled(); expect(downloadForumFile).not.toHaveBeenCalled();
    if (action === '取消') await click('取消'); else expect((await back()).defaultPrevented).toBe(true);
    expect(props.onClose).toHaveBeenCalledOnce(); expect(fetchMock).not.toHaveBeenCalled(); expect(downloadForumFile).not.toHaveBeenCalled();
  });

  it('确认快速双击只扣一次，等待时保护返回，成功只下载服务器核验过的dl_url', async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const props = await mount(); const confirm = button('确认支付 1 O币');
    await act(async () => { confirm.click(); confirm.click(); });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe('/forum' + href);
    expect(fetchMock.mock.calls[0][1]!.method).toBe('POST');
    const form = fetchMock.mock.calls[0][1]!.body as FormData;
    expect(form.get('expected_cost')).toBe('1'); expect(form.get('_csrf')).toBe('fixture-only-zip-ui-csrf');
    expect(form.get('operation_id')).toMatch(/^[a-f0-9]{32}$/);
    expect(button('关闭下载确认').disabled).toBe(true);
    expect((await back()).defaultPrevented).toBe(true); expect(props.onClose).not.toHaveBeenCalled();
    expect(downloadForumFile).not.toHaveBeenCalled();
    await act(async () => resolve(json({ ok: true, ob_balance: 9, dl_url: dl })));
    expect(props.onComplete).toHaveBeenCalledWith(expect.objectContaining({ unlocked: true, balance: 9 }));
    expect(downloadForumFile).toHaveBeenCalledExactlyOnceWith(dl, 'fixture.zip');
    expect(props.onClose).toHaveBeenCalledOnce(); expect(props.onBusyChange).toHaveBeenLastCalledWith(false);
  });

  it.each(['insufficient', 'unknown'] as const)('%s余额禁止支付，保留钱包入口且不发请求', async state => {
    const markup = state === 'unknown' ? fixture().replace('<span data-ob-balance>10</span>', '') : fixture(0);
    const props = await mount(markup);
    expect(button('确认支付 1 O币').disabled).toBe(true);
    await click('确认支付 1 O币'); expect(fetchMock).not.toHaveBeenCalled();
    await click('查看钱包'); expect(props.onWallet).toHaveBeenCalledOnce(); expect(downloadForumFile).not.toHaveBeenCalled();
    if (state === 'unknown') { await click('刷新核对'); expect(props.onReload).toHaveBeenCalledOnce(); }
  });

  it.each(['network', 'incomplete-response'] as const)('%s未确认结果禁止重复支付，刷新之前不会再次POST或下载', async failure => {
    if (failure === 'network') fetchMock.mockRejectedValueOnce(new TypeError('synthetic network interruption'));
    else fetchMock.mockResolvedValueOnce(json({ ok: true, ob_balance: 9 }));
    const props = await mount(); await click('确认支付 1 O币');
    expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(button('确认支付 1 O币').disabled).toBe(true);
    await click('确认支付 1 O币'); expect(fetchMock).toHaveBeenCalledOnce(); expect(downloadForumFile).not.toHaveBeenCalled();
    await click('刷新核对'); expect(props.onReload).toHaveBeenCalledOnce(); expect(props.onComplete).not.toHaveBeenCalled();
  });

  it('登录限制只发起App登录，未激活的确认框不抢系统返回', async () => {
    const props = await mount(fixture(10, true), false);
    expect((await back()).defaultPrevented).toBe(false);
    await act(async () => root.render(createElement(ZipUnlockDialog, { ...props, active: true })));
    await click('登录后继续'); expect(props.onLogin).toHaveBeenCalledOnce(); expect(fetchMock).not.toHaveBeenCalled(); expect(downloadForumFile).not.toHaveBeenCalled();
  });
});
