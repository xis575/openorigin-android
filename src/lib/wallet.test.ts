import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadWallet, parseWallet, WalletError, WALLET_PATH } from './wallet';
import { walletFixture } from '../test-fixtures/wallet';

const fetchMock = vi.fn<typeof fetch>();
const response = (html = walletFixture(), status = 200) => new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('服务器钱包数据解析', () => {
  it('顶栏也有余额时，读取钱包卡片中的余额', () => {
    const html = walletFixture().replace('<body data-page="account">', '<body data-page="account"><header><span data-ob-balance>999999</span></header>');
    expect(parseWallet(html).balance.value).toBe('123.45');
  });
  it('保留真实字符串精度、四项统计、全部规则的主副说明与进度', () => {
    const data = parseWallet(walletFixture({ balance: '1,234.5678' }));
    expect(data.balance).toEqual({ label: '可用测试币', value: '1,234.5678' });
    expect(data.totals.map(item => item.value)).toEqual(['234.56', '78.90', '12.34']);
    expect(data.earn.title).toBe('合成获取说明'); expect(data.earn.description).toContain('测试服务器'); expect(data.earn.rules).toHaveLength(6); expect(data.spend.rules).toHaveLength(2);
    expect(data.earn.rules[0]).toEqual({ name: '获取规则 1', description: '获取说明 1', amount: '获取数值 1', amountDescription: '获取附注 1', progress: '合成进度 1 合成补充 1' });
    expect(parseWallet(walletFixture({ earnCount: 7 })).earn.rules).toHaveLength(7);
  });
  it('解析资金变化、主题链接、日期和余额；空明细为真实空态', () => {
    const data = parseWallet(walletFixture());
    expect(data.entries[0]).toEqual({ delta: '+2.50', description: '合成测试变动：合成测试主题', meta: '2000-01-01 · 余额 123.45', path: '/msg?id=700001' });
    expect(data.entries[1].delta).toBe('−1.25'); expect(parseWallet(walletFixture({ empty: true })).entries).toEqual([]);
  });
  it('丢失或空白余额、累计统计、规则及明细容器时不伪造0', () => {
    for (const html of [walletFixture().replace('data-ob-balance', 'data-other'), walletFixture().replace('>123.45</strong>', '></strong>'), walletFixture().replace('<span>合成累计奖励</span><strong>12.34</strong>', ''), walletFixture().replace('aria-labelledby="ob-spend-heading"', 'aria-labelledby="other"'), walletFixture().replace('id="ob-ledger-history"', 'id="other-history"')]) {
      expect(() => parseWallet(html)).toThrow(WalletError);
    }
  });
  it('登录页面明确报login_required，不作为空钱包', () => {
    for (const html of ['<body data-page="login"></body>', '<form data-auth-form action="/actions/login"></form>']) {
      try { parseWallet(html); throw Error('expected login rejection'); } catch (error) { expect(error).toMatchObject({ code: 'login_required' }); }
    }
  });
  it('只保留安全的论坛主题导航；不执行或渲染远端HTML', () => {
    for (const topicHref of ['javascript:alert(1)', 'https://elsewhere.test/topic', 'https://user:pass@openorigin.link/msg?id=1', '/actions/delete', '/__openorigin_android__/index.html']) expect(parseWallet(walletFixture({ topicHref })).entries[0].path).toBeUndefined();
    const html = walletFixture().replace('合成测试主题</a>', '&lt;img src=x onerror=alert(1)&gt;</a>') + '<script>window.walletInjected=true</script>';
    expect(parseWallet(html).entries[0].description).toContain('<img src=x'); expect((window as unknown as Record<string, unknown>).walletInjected).toBeUndefined();
  });
});

describe('钱包只读请求与取消', () => {
  it('使用约定代理路径与登录Cookie，不缓存、不发送变更请求', async () => {
    fetchMock.mockResolvedValue(response()); await loadWallet();
    expect(fetchMock).toHaveBeenCalledWith('/forum' + WALLET_PATH, expect.objectContaining({ method: 'GET', credentials: 'include', cache: 'no-store', signal: expect.any(AbortSignal) }));
  });
  it('401和登录重定向均为login_required', async () => {
    fetchMock.mockResolvedValueOnce(response('', 401)); await expect(loadWallet()).rejects.toMatchObject({ code: 'login_required' });
    const redirected = response('<p>login</p>'); Object.defineProperty(redirected, 'url', { value: 'http://localhost/forum/login?next=%2Faccount' });
    fetchMock.mockResolvedValueOnce(redirected); await expect(loadWallet()).rejects.toMatchObject({ code: 'login_required' });
  });
  it('HTTP失败、错误类型和网络异常不返回默认余额', async () => {
    fetchMock.mockResolvedValueOnce(response('', 503)); await expect(loadWallet()).rejects.toMatchObject({ code: 'network' });
    fetchMock.mockResolvedValueOnce(new Response('{}', { headers: { 'Content-Type': 'application/json' } })); await expect(loadWallet()).rejects.toMatchObject({ code: 'invalid_data' });
    fetchMock.mockRejectedValueOnce(new TypeError('offline')); await expect(loadWallet()).rejects.toMatchObject({ code: 'network' });
  });
  it('已取消不发请求，响应体返回前取消也不会交付旧数据', async () => {
    const first = new AbortController(); first.abort(); await expect(loadWallet(first.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(fetchMock).not.toHaveBeenCalled();
    let finish!: (value: string) => void;
    const body = new Promise<string>(resolve => { finish = resolve; });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, url: '', headers: new Headers({ 'Content-Type': 'text/html' }), text: () => body } as Response);
    const second = new AbortController(), pending = loadWallet(second.signal); await Promise.resolve(); second.abort(); finish(walletFixture());
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('超时中止HTTP并返回可重试错误', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))));
    const pending = loadWallet(), assertion = expect(pending).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(15000); await assertion;
  });
});
