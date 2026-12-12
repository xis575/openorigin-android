import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseFootprints, submitFootprintAction, type FootprintAction } from './footprints';

const path = '/user?identity=synthetic&view=history';
const token = 'fixture-footprint-csrf';
const html = `<meta name="csrf-token" content="${token}"><main>
  <div data-history-page-toolbar>
    <label><input data-history-record-toggle type="checkbox" checked>记录浏览足迹</label>
    <button data-history-page-clear>清空全部足迹</button>
  </div>
  <ul data-history-page-list><li data-history-page-row="41">
    <h3>合成主题</h3><a href="/msg?id=41#read">阅读帖子 →</a>
    <time>17分钟前 · 看过 4 次</time><button data-history-page-remove="41">移除</button>
  </li></ul></main>`;
const main = (markup: string) => new DOMParser().parseFromString(markup, 'text/html').querySelector('main')!;
function parse(markup = html) {
  const nodes = [...parseFootprints(main(markup), path).values()];
  const actions = nodes.flatMap(node => node.kind === 'footprint-action' ? [node.action] : node.remove ? [node.remove] : []);
  return { nodes, action: (kind: FootprintAction['kind']) => actions.find(item => item.kind === kind)! };
}
const send = (action: FootprintAction) => submitFootprintAction(action, { confirmed: true });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('个人主页足迹标记与操作', () => {
  it('仅从足迹页的真实标记提取操作和记录，保留访问时间次数和打开链接，解析不写入', () => {
    const view = parse();
    expect(view.nodes).toHaveLength(3);
    expect(view.nodes.at(-1)).toMatchObject({ kind: 'footprint-entry', title: '合成主题', time: '17分钟前 · 看过 4 次', href: '/msg?id=41#read', remove: { kind: 'remove', disabled: false } });
    expect(view.action('toggle')).toMatchObject({ enabled: true, disabled: false });
    expect(JSON.stringify(view.nodes)).not.toContain(token);
    expect(parseFootprints(main(html), '/user?identity=synthetic&view=saved').size).toBe(0);
    expect(parseFootprints(main(html), path + '&view=saved').size).toBe(0);
    expect(parseFootprints(main('<main><button>清空全部足迹</button></main>'), path).size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('不折叠包含额外链接或表单的足迹行，缺失和隐藏操作不生成按钮', () => {
    for (const extra of ['<a href="/user?identity=other">作者</a>', '<form><button>其他操作</button></form>']) {
      const view = parse(html.replace('</li>', extra + '</li>'));
      expect(view.nodes.some(node => node.kind === 'footprint-entry')).toBe(false);
      expect(view.action('remove')).toBeDefined();
    }
    const noButton = parse(html.replace('data-history-page-remove', 'hidden data-history-page-remove'));
    expect(noButton.action('remove')).toBeUndefined();
  });

  it('未确认、错误行 ID、禁用权限、失效校验及复制动作对象一律不发请求', async () => {
    const action = parse().action('remove');
    await expect(submitFootprintAction(action)).rejects.toThrow('确认');
    await expect(send({ ...action })).rejects.toThrow('刷新');
    for (const markup of [
      html.replace(token, ''),
      html.replace('data-history-page-remove="41"', 'data-history-page-remove="42"'),
      html.replace('/msg?id=41#read', '/msg?id=29'),
      html.replace('data-history-page-remove', 'disabled data-history-page-remove'),
    ]) {
      const invalid = parse(markup).action('remove');
      expect(invalid.disabled).toBe(true);
      await expect(send(invalid)).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['remove', 'clear', 'toggle'] as const)('%s 只发送站点提供的字段并在确认后禁用旧页面', async kind => {
    const view = parse();
    fetchMock.mockResolvedValueOnce(json(kind === 'toggle' ? { enabled: false } : { ok: true }));
    await expect(send(view.action(kind))).resolves.toMatchObject({ message: expect.any(String) });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/forum/actions/community');
    expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
    expect(Object.fromEntries(options!.body as FormData)).toEqual({ _csrf: token, action: 'history_' + kind, ...(kind === 'remove' ? { id: '41' } : kind === 'toggle' ? { enabled: '0' } : {}) });
    await expect(send(view.action('clear'))).rejects.toMatchObject({ requiresReload: true });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('跨按钮并发、取消后的迟到确认都不会造成重复提交', async () => {
    const view = parse(), controller = new AbortController();
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = submitFootprintAction(view.action('remove'), { confirmed: true, signal: controller.signal });
    await expect(send(view.action('clear'))).rejects.toThrow('尚未完成');
    controller.abort();
    finish(json({ ok: true }));
    await expect(pending).rejects.toMatchObject({ requiresReload: true });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('超时取消请求并要求刷新，避免重复清空', async () => {
    vi.useFakeTimers();
    const view = parse();
    fetchMock.mockImplementationOnce((_, options) => new Promise((_, reject) => {
      options!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const failure = expect(send(view.action('clear'))).rejects.toMatchObject({ requiresReload: true });
    await vi.advanceTimersByTimeAsync(25000);
    await failure;
    await expect(send(view.action('clear'))).rejects.toThrow('刷新');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('登录过期、失败、未明确确认或记录开关状态相反时不报告成功', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 401));
    await expect(send(parse().action('clear'))).rejects.toMatchObject({ loginRequired: true });
    for (const response of [json({ ok: false }), json({}), json({ error: '未开放' }, 403), new Response('<html/>')]) {
      fetchMock.mockResolvedValueOnce(response);
      await expect(send(parse().action('remove'))).rejects.toMatchObject({ requiresReload: true });
    }
    fetchMock.mockResolvedValueOnce(json({ enabled: false }));
    await expect(send(parse(html.replace(' checked', '')).action('toggle'))).rejects.toMatchObject({ requiresReload: true });
    expect((fetchMock.mock.lastCall![1]!.body as FormData).get('enabled')).toBe('1');
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(send(parse().action('clear'))).rejects.toThrow('尚未确认');
  });
});
