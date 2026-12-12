import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiNewsJumpPath, aiNewsPath, aiNewsSearchPath, isAiNewsPath, loadAiNews, parseAiNews, AiNewsError } from './ai-news';
import { newsArchive, newsArticle } from './ai-news.test-fixtures';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('AI新闻实际HTML协议的独立合成回归', () => {
  it('保留分类、文章来源、标签、带名数字及分页状态，不按位置推断数字', () => {
    const parsed = parseAiNews(newsArchive(), '/ai-news?cat=model');
    expect(parsed.kind).toBe('archive'); if (parsed.kind !== 'archive') return;
    expect(parsed.categories).toHaveLength(3); expect(parsed.categories[1]).toMatchObject({ label: '大模型', count: '1', current: true });
    expect(parsed.items[0]).toMatchObject({ id: 'fixture-1', title: '合成新闻', views: '12', comments: '0', tags: ['标签一', '标签二'], origin: '合成来源' });
    expect(parsed.pagination).toEqual([expect.objectContaining({ direction: 'previous', disabled: true }), expect.objectContaining({ current: true, label: '1' }), expect.objectContaining({ direction: 'next', href: '/ai-news?cat=model&page=2' })]);
  });
  it('同目标页码让位于方向键，保留当前页、禁用状态、远页和不同筛选目标', () => {
    const doc = new DOMParser().parseFromString(newsArchive(), 'text/html');
    doc.querySelector('.o-pagination')!.innerHTML = `
      <a class="o-pager-m-btn" rel="prev" href="?cat=model&amp;page=1">‹ 上一页</a>
      <a class="o-pager-m-num" href="?cat=model&amp;page=1">1</a>
      <span class="o-pager-m-num is-current">2</span>
      <a class="o-pager-m-num" href="?page=3&amp;cat=model">3</a>
      <a class="o-pager-m-num" href="?cat=model&amp;page=4">4</a>
      <a class="o-pager-m-num" href="?cat=model&amp;page=4">4</a>
      <a class="o-pager-m-num" href="?cat=other&amp;page=3">其他分类</a>
      <a class="o-pager-m-num" aria-disabled="true" href="?cat=model&amp;page=3">不可用</a>
      <a class="o-pager-m-btn" rel="next" href="?cat=model&amp;page=3">下一页 ›</a>`;
    const data = parseAiNews(doc.documentElement.outerHTML, '/ai-news?cat=model&page=2');
    if (data.kind !== 'archive') throw new Error('fixture');
    expect(data.pagination).toMatchObject([
      { direction: 'previous', href: '/ai-news?cat=model&page=1' }, { current: true, label: '2' },
      { label: '4', href: '/ai-news?cat=model&page=4' }, { href: '/ai-news?cat=other&page=3' },
      { disabled: true, label: '不可用' }, { direction: 'next', href: '/ai-news?cat=model&page=3' },
    ]);
  });
  it('相同ID重复卡片去重，未知结构或损坏标题不冒充空列表', () => {
    const doc = new DOMParser().parseFromString(newsArchive(), 'text/html'), list = doc.querySelector('.o-ainews-list')!;
    list.append(list.firstElementChild!.cloneNode(true));
    const data = parseAiNews(doc.documentElement.outerHTML, '/ai-news');
    expect(data.kind === 'archive' && data.items).toHaveLength(1);
    expect(() => parseAiNews('<main><p>访问校验</p></main>', '/ai-news')).toThrow(AiNewsError);
    expect(() => parseAiNews(newsArchive().replace('href="/ai-news?id=fixture-1">合成新闻', 'href="https://other.test/">合成新闻'), '/ai-news')).toThrow();
    doc.querySelector('.o-ainews-list')!.replaceChildren();
    expect(parseAiNews(doc.documentElement.outerHTML, '/ai-news')).toMatchObject({ kind: 'archive', items: [] });
  });
  it('搜索以原GET表单q字段提交，保留分类并去除旧页码和旧关键词', () => {
    const data = parseAiNews(newsArchive(), '/ai-news?cat=model&page=2'); if (data.kind !== 'archive') throw new Error('fixture');
    expect(aiNewsSearchPath(data, '  AI & Agent  ')).toBe('/ai-news?cat=model&q=AI+%26+Agent');
    expect(aiNewsSearchPath(data, '')).toBe('/ai-news?cat=model');
    expect(() => aiNewsSearchPath(data, 'x'.repeat(81))).toThrow('最多 80');
  });
  it('跳页沿用原GET action与min/max，保留q/cat并拒绝越界页码', () => {
    const html = newsArchive().replace('</nav></main>', '<form method="get" action="/ai-news"><input type="hidden" name="cat" value="model"><input type="number" name="page" min="1" max="4" value="2"><button type="submit">前往</button></form></nav></main>');
    const data = parseAiNews(html, '/ai-news?cat=model&q=AI&page=2'); if (data.kind !== 'archive') throw new Error('fixture');
    expect(data.jump).toMatchObject({ action: '/ai-news', field: 'page', min: '1', max: '4', value: '2' });
    expect(aiNewsJumpPath(data, '3')).toBe('/ai-news?cat=model&q=AI&page=3');
    for (const value of ['0', '5', '2.5', 'invalid']) expect(() => aiNewsJumpPath(data, value)).toThrow('允许范围');
  });
  it('译文与template原文均经既有正文清洗，互动只关联服务端声明的真实topicID', () => {
    const data = parseAiNews(newsArticle(), '/ai-news?id=fixture-1'); if (data.kind !== 'article') throw new Error('fixture');
    expect(data.title).toContain('合成译文'); expect(data.original?.title).toContain('Original fixture');
    expect(data.html).toContain('合成译文正文'); expect(data.original?.html).toContain('Original fixture body');
    expect(data.html).not.toMatch(/<script|javascript:|onerror=/); expect(data.discussionPath).toBe('/msg?id=501');
    expect(data.tags).toEqual([{ label: '# 合成标签', href: '/ai-news?q=fixture' }]);
    const withoutTopic = parseAiNews(newsArticle('fixture-1', 'invalid'), '/ai-news?id=fixture-1');
    expect(withoutTopic.kind === 'article' ? withoutTopic.discussionPath : 'wrong fixture').toBeUndefined();
    expect(() => parseAiNews(newsArticle('other'), '/ai-news?id=fixture-1')).toThrow();
  });
  it('拒绝站外、伪协议和重复文章ID，并保留实际分类与搜索参数', () => {
    expect(aiNewsPath('/ai-news?cat=model&q=AI&page=2')).toBe('/ai-news?cat=model&q=AI&page=2');
    for (const value of ['https://other.test/ai-news', '/msg?id=1', 'javascript:alert(1)', '/ai-news?id=x&id=y', '/ai-news?id=']) expect(isAiNewsPath(value)).toBe(false);
    expect(isAiNewsPath('/ai-news?id=ac-test')).toBe(true);
  });
  it('只发GET，核对HTTP和内容类型，终止请求不再接收迟到结果', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(newsArchive(), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })); vi.stubGlobal('fetch', fetcher);
    await expect(loadAiNews('/ai-news?cat=model')).resolves.toMatchObject({ kind: 'archive' });
    expect(fetcher.mock.calls[0]).toEqual([expect.stringContaining('/ai-news?cat=model'), expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'same-origin' })]);
    fetcher.mockResolvedValueOnce(new Response('{}', { headers: { 'Content-Type': 'application/json' } })); await expect(loadAiNews('/ai-news')).rejects.toMatchObject({ code: 'unsupported' });
    for (const [status, code] of [[401, 'login_required'], [403, 'permission_denied'], [404, 'not_found']] as const) { fetcher.mockResolvedValueOnce(new Response('', { status })); await expect(loadAiNews('/ai-news')).rejects.toMatchObject({ code }); }
    const controller = new AbortController(); controller.abort(); const calls = fetcher.mock.calls.length;
    await expect(loadAiNews('/ai-news', controller.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(fetcher).toHaveBeenCalledTimes(calls);
  });
  it('页面被替换或离开前台时能取消等待，超时有可重试的真实错误', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_path, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))));
    const pending = loadAiNews('/ai-news'); const assertion = expect(pending).rejects.toMatchObject({ code: 'network', message: expect.stringContaining('超时') });
    await vi.advanceTimersByTimeAsync(20000); await assertion;
    const controller = new AbortController(), aborted = loadAiNews('/ai-news', controller.signal); const abortedAssertion = expect(aborted).rejects.toMatchObject({ name: 'AbortError' }); controller.abort(); await abortedAssertion;
  });
});
