import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoinError, loadCoinContext, loadZipUnlock, parseCoinContext, parseZipUnlockContexts, submitCoins, submitZipUnlock } from './coins';

const csrf = 'synthetic-only-csrf-for-protocol-tests';
const attachmentId = 'a'.repeat(32), otherId = 'b'.repeat(32), path = '/msg?id=4242';
const href = `/attachment?id=${attachmentId}`, download = `${href}&dl=1`;
const fixture = (options: { mode?: string; my?: number; balance?: number; locked?: boolean; topic?: string; version?: string; zip?: boolean } = {}) => `<html><head><meta name="csrf-token" content="${csrf}"></head><body>
${options.mode === 'guest' ? '<a class="o-login" href="/login">登录</a>' : '<details class="o-account"></details>'}
<article class="o-op-card">${options.locked ? '<div class="o-locked-content">权限不足</div>' : ''}</article>
<div data-topic-coin data-mode="${options.mode || 'member'}" data-topic="${options.topic || '4242'}" data-visibility="${options.version ?? '7'}" data-my-coins="${options.my || 0}" data-total-coins="8" data-tipper-count="5" data-user-balance="${options.balance ?? 20}"><div data-ob-bar="1"><span class="o-ob-bar-cnt">2 人</span></div><div data-ob-bar="2"><span class="o-ob-bar-cnt">3 人</span></div></div>
${options.zip === false ? '' : `<a data-ob-zip-dl data-cost="1" data-file-name="synthetic.zip" data-file-size="1 KB" href="${href}">解锁</a>`}</body></html>`;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Retry-After': '12' } });
const acknowledged = (my = 1) => json({ ob_balance: 19, summary: { my_coins: my, total_coins: 9, tipper_count: 6, dist: { 1: 3, 2: 3 } }, message: '投币成功' });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe('O币投币确认协议', () => {
  it('解析真实data属性且隐藏CSRF，副本不携带提交权限', async () => {
    const context = parseCoinContext(fixture(), path);
    expect(context).toMatchObject({ enabled: true, mode: 'member', balance: 20, topicId: '4242', myCoins: 0, totalCoins: 8, distribution: { 1: 2, 2: 3 } });
    expect(JSON.stringify(context)).not.toContain(csrf);
    await expect(submitCoins({ ...context }, 1, { confirmed: true })).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([{ mode: 'guest' }, { mode: 'author' }, { mode: 'disabled' }, { locked: true }, { my: 2 }, { topic: '999' }, { version: '' }])('权限/满额/上下文限制在提交前生效：%o', async options => {
    const context = parseCoinContext(fixture(options), path);
    expect(context.enabled).toBe(false);
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toBeInstanceOf(CoinError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('需要显式确认、1/2累计数量及足够余额，不能通过修改UI对象绕过余额', async () => {
    const context = parseCoinContext(fixture({ balance: 0 }), path);
    await expect(submitCoins(context, 1)).rejects.toMatchObject({ code: 'confirmation_required' });
    await expect(submitCoins(context, 3, { confirmed: true })).rejects.toMatchObject({ code: 'invalid_input' });
    context.balance = 999;
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toMatchObject({ code: 'insufficient_balance' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('已投1追加到2发送累计2，只确认服务器余额与summary；旧context不可再次提交', async () => {
    const context = parseCoinContext(fixture({ my: 1 }), path);
    fetchMock.mockImplementation(async (url, init) => {
      expect(String(url)).toBe('/forum/actions/community');
      expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store' });
      const body = init!.body as FormData;
      expect(Object.fromEntries(body.entries())).toMatchObject({ action: 'tip_topic', _csrf: csrf, topic_id: '4242', coins: '2', expected_visibility_version: '7' });
      expect(body.get('operation_id')).toMatch(/^[a-f0-9]{32}$/);
      return acknowledged(2);
    });
    const result = await submitCoins(context, 2, { confirmed: true });
    expect(result).toMatchObject({ balance: 19, context: { myCoins: 2, enabled: false, balance: 19 } });
    expect(context.myCoins).toBe(1);
    await expect(submitCoins(context, 2, { confirmed: true })).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('一次成功后只允许新context追加，其他同帖旧快照失效', async () => {
    const context = parseCoinContext(fixture(), path), another = parseCoinContext(fixture(), path);
    fetchMock.mockResolvedValueOnce(acknowledged(1)).mockResolvedValueOnce(acknowledged(2));
    const result = await submitCoins(context, 1, { confirmed: true });
    await expect(submitCoins(another, 1, { confirmed: true })).rejects.toMatchObject({ code: 'context_expired' });
    expect((await submitCoins(result.context, 2, { confirmed: true })).context.myCoins).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it('同一帖子跨context共享在途锁，未收到确认不自动重试', async () => {
    const first = parseCoinContext(fixture(), path), second = parseCoinContext(fixture(), path);
    let finish!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const request = submitCoins(first, 1, { confirmed: true });
    await expect(submitCoins(second, 1, { confirmed: true })).rejects.toMatchObject({ code: 'busy' });
    finish(acknowledged()); await request;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each([new TypeError('offline'), new DOMException('cancelled', 'AbortError')])('发送后中断必须刷新，不复用operation发第二次：%o', async failure => {
    const context = parseCoinContext(fixture(), path);
    fetchMock.mockRejectedValue(failure);
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each([[401, 'login_required'], [403, 'permission_denied'], [409, 'conflict'], [429, 'rate_limited'], [500, 'uncertain']] as const)('HTTP %i保留错误并禁重试', async (status, code) => {
    const context = parseCoinContext(fixture(), path);
    fetchMock.mockResolvedValue(json({ error: '合成拒绝', code: 'synthetic_error' }, status));
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toMatchObject({ code, requiresReload: true });
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each([{ message: 'only message' }, { ob_balance: 19, summary: { my_coins: 2 } }, { ob_balance: '19', summary: { my_coins: 1, total_coins: 9, tipper_count: 5 } }])('不完整确认不模拟扣币：%o', async payload => {
    const context = parseCoinContext(fixture(), path); fetchMock.mockResolvedValue(json(payload));
    await expect(submitCoins(context, 1, { confirmed: true })).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
    expect(context.balance).toBe(20);
  });
  it('预先abort无POST且不锁死可用context，GET helper只读原帖', async () => {
    const context = parseCoinContext(fixture(), path), controller = new AbortController(); controller.abort();
    await expect(submitCoins(context, 1, { confirmed: true, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(new Response(fixture(), { headers: { 'Content-Type': 'text/html' } }));
    expect((await loadCoinContext(path)).enabled).toBe(true);
    expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
  });
});

describe('ZIP首次解锁协议', () => {
  it('只解析页面真实标记，拒绝站外或非附件href，不序列化CSRF', () => {
    const contexts = parseZipUnlockContexts(fixture() + '<a data-ob-zip-dl href="https://example.com/attachment?id=123">bad</a><a data-ob-zip-dl href="/actions/community">bad</a>', path);
    expect(contexts).toHaveLength(1); expect(contexts[0]).toMatchObject({ href, fileName: 'synthetic.zip', cost: 1, enabled: true });
    expect(JSON.stringify(contexts)).not.toContain(csrf);
  });
  it('确认前不POST；成功仅返回同附件dl地址，不GET购买链接或自动下载', async () => {
    const context = parseZipUnlockContexts(fixture(), path)[0];
    await expect(submitZipUnlock(context)).rejects.toMatchObject({ code: 'confirmation_required' });
    fetchMock.mockImplementation(async (url, init) => {
      expect(String(url)).toBe(`/forum${href}`);
      expect(Object.fromEntries((init!.body as FormData).entries())).toMatchObject({ _csrf: csrf, expected_cost: '1' });
      return json({ ok: true, ob_balance: 19, dl_url: download });
    });
    const result = await submitZipUnlock(context, { confirmed: true });
    expect(result).toMatchObject({ downloadPath: download, balance: 19, context: { unlocked: true, enabled: true, cost: 0 } });
    expect((await submitZipUnlock(context, { confirmed: true })).downloadPath).toBe(download);
    expect((await submitZipUnlock(result.context, { confirmed: true })).downloadPath).toBe(download);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('真实data-cost=0按零费确认，成功后重复下载不产生第二次POST；缺失费用不猜1', async () => {
    const free = parseZipUnlockContexts(fixture().replace('data-cost="1"', 'data-cost="0"'), path)[0];
    expect(free).toMatchObject({ cost: 0, enabled: true, unlocked: true });
    fetchMock.mockImplementation(async (_url, init) => {
      expect((init!.body as FormData).get('expected_cost')).toBe('0');
      return json({ ok: true, ob_balance: 20, dl_url: download });
    });
    const result = await submitZipUnlock(free, { confirmed: true });
    await submitZipUnlock(result.context, { confirmed: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(parseZipUnlockContexts(fixture().replace('data-cost="1"', ''), path)[0].enabled).toBe(false);
  });
  it('页面真实零费dl=1链接直接下载，不提交确认或扣币请求', async () => {
    const free = parseZipUnlockContexts(fixture().replace('data-cost="1"', 'data-cost="0"').replace(`href="${href}"`, `href="${download}"`), path)[0];
    expect((await submitZipUnlock(free, { confirmed: true })).downloadPath).toBe(download);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([`https://example.com${download}`, `/attachment?id=${otherId}&dl=1`, href, '/login'])('错误下载回执强制刷新：%s', async dlUrl => {
    const context = parseZipUnlockContexts(fixture(), path)[0];
    fetchMock.mockResolvedValue(json({ ok: true, ob_balance: 19, dl_url: dlUrl }));
    await expect(submitZipUnlock(context, { confirmed: true })).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('余额不足、游客阻止消费；load只GET来源页面并要求匹配已渲染附件', async () => {
    const poor = parseZipUnlockContexts(fixture({ balance: 0 }), path)[0], guest = parseZipUnlockContexts(fixture({ mode: 'guest' }), path)[0];
    await expect(submitZipUnlock(poor, { confirmed: true })).rejects.toMatchObject({ code: 'insufficient_balance' });
    await expect(submitZipUnlock(guest, { confirmed: true })).rejects.toMatchObject({ code: 'login_required' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(new Response(fixture(), { headers: { 'Content-Type': 'text/html' } }));
    expect((await loadZipUnlock(path, href)).href).toBe(href);
    expect(fetchMock.mock.calls[0][0]).toBe('/forum/msg?id=4242');
    expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
  });
});
