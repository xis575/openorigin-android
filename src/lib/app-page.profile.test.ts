import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForumPage from '../components/ForumPage';
import { parseAppPage, type AppPageNode } from './app-page';

vi.mock('konsta/react', () => ({ Button: ({ children, rounded: _rounded, tonal: _tonal, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean }) => createElement('button', { type: 'button', ...props }, children) }));

const path = '/user?identity=synthetic-profile';
const tag = (index: number) => `<a class="o-tag" href="/?view=list&amp;section=3&amp;tags%5B0%5D=${index}">标签${index}</a>`;
const topic = `<article class="o-topic-row" data-topic-id="42"><span class="o-hot-mark" aria-label="24小时全站热门"><span>热门</span></span><div class="o-topic-main"><h2><a data-topic-link href="/msg?id=42" title="独立合成的帖子摘要">合成帖子标题</a></h2><div class="o-topic-meta"><span class="o-topic-byline"><a class="o-topic-byline-author" href="${path}"><span class="o-topic-byline-name">合成成员</span></a><span class="o-level">Lv2</span></span><time title="发布于 2026-12-11 12:00">2小时前</time></div><span class="o-post-tags">${[1, 2, 3, 4, 5].map(tag).join('')}</span></div><div class="o-topic-metrics"><span class="o-metric-item" title="获投 2 O币（0 人投币）"><strong>2</strong></span><span class="o-metric-item" title="浏览量"><strong>101</strong></span><span class="o-metric-item" title="点赞量"><strong>14</strong></span><span class="o-metric-item" title="回复数"><strong>11</strong></span><span class="o-metric-time" title="最新回复于 2026-12-11 13:00">1小时前</span></div><p>尚未识别的新资料</p></article>`;
const pager = `<nav class="o-pagination" aria-label="分页"><div class="o-pager-m-group"><span class="o-pager-m-btn is-disabled" aria-disabled="true">‹ 上一页</span><span class="o-pager-m-num is-current" aria-current="page">1</span><a class="o-pager-m-btn" rel="next" href="${path}&amp;view=posts&amp;url=2">下一页 ›</a><span>共 5 页</span></div></nav>`;
const form = '<form data-v2-form method="post" action="/actions/community"><input type="hidden" name="action" value="save_fixture_topic"><input type="hidden" name="id" value="42"><button type="submit">收藏此帖</button></form>';
const wrap = (body: string) => `<meta name="csrf-token" content="synthetic-profile-form-csrf"><main class="o-profile-page">${body}</main>`;
const fixture = wrap(`<section class="o-pf-hero"><div class="o-pf-avatar"><img src="/assets/fixture-avatar.png"></div><div class="o-pf-name-row"><h1>合成成员</h1><span class="o-level">Lv2</span></div><div class="o-pf-meta-row"><span>UID 123</span><span>加入于 2026-12-01</span></div><p class="o-pf-bio">公开的合成简介</p><div class="o-pf-stats"><a class="o-pf-stat is-active" href="${path}&amp;view=posts"><strong>1</strong><span>帖子</span></a><a class="o-pf-stat" href="${path}&amp;view=replies"><strong>4</strong><span>评论</span></a><div class="o-pf-stat"><strong>77</strong><span>收藏展示统计</span></div></div></section><section class="o-pf-content"><nav class="o-pf-tabs" aria-label="成员内容"><a aria-current="page" href="${path}&amp;view=posts">发布的帖子</a><a href="${path}&amp;view=replies">评论回复</a></nav><div class="o-ui-profile-posts">${topic}</div></section>${pager}`);
const flat = (nodes: AppPageNode[]): AppPageNode[] => nodes.flatMap(node => [node, ...(node.kind === 'metric-list' ? node.entries.flatMap(entry => flat(entry.children)) : []), ...('children' in node ? flat(node.children) : node.kind === 'tabs' ? node.tabs.flatMap(tab => flat(tab.children)) : [])]);
let root: Root | undefined, host: HTMLDivElement | undefined;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (_callback: FrameRequestCallback) => 1); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  fetchMock.mockReset(); fetchMock.mockImplementation(async () => new Response(fixture, { headers: { 'Content-Type': 'text/html' } }));
});
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; host?.remove(); host = undefined; vi.unstubAllGlobals(); });

describe('个人资料的已发布HTML结构', () => {
  it('关注摘要保留同一行的原始runs、数字强调及真实链接，组件中呈现完整句子', async () => {
    const html = wrap('<div class="o-flw-summary-bar"><span>共有 <strong data-follower-count="synthetic-profile">12</strong> 位成员关注了 <a href="/user?identity=synthetic-member">合成成员</a><em>（保留原始说明）</em></span></div>');
    const textNodes = flat(parseAppPage(html, path + '&view=followers').nodes).filter(node => node.kind === 'text');
    expect(textNodes).toHaveLength(1);
    expect(textNodes[0].kind === 'text' && textNodes[0].runs.map(run => run.text).join('')).toBe('共有 12 位成员关注了 合成成员（保留原始说明）');
    expect(textNodes[0].kind === 'text' && textNodes[0].runs).toContainEqual(expect.objectContaining({ text: '12', strong: true }));
    expect(textNodes[0].kind === 'text' && textNodes[0].runs).toContainEqual(expect.objectContaining({ text: '合成成员', href: '/user?identity=synthetic-member' }));
    fetchMock.mockImplementation(async () => new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root!.render(createElement(ForumPage, { path: path + '&view=followers', user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), onDownload: vi.fn() })));
    expect(host.querySelectorAll('.oo-forum-text')).toHaveLength(1);
    expect(host.querySelector('.oo-forum-text')?.textContent).toBe('共有 12 位成员关注了 合成成员（保留原始说明）');
  });

  it('关注摘要含表单、图片或未知分组时保留通用解析，不吞掉原操作和附加信息', () => {
    const html = wrap('<div class="o-flw-summary-bar"><span>共有 <strong>0</strong> 位成员关注了合成成员</span>' + form + '<img src="/assets/synthetic-summary.png" alt="原有摘要图片"><section><p>未知分组说明</p></section></div>');
    const parsed = parseAppPage(html, path + '&view=followers'), nodes = flat(parsed.nodes);
    expect(parsed.forms).toHaveLength(1); expect(nodes.filter(node => node.kind === 'form')).toHaveLength(1);
    expect(nodes.some(node => node.kind === 'image' && node.alt === '原有摘要图片')).toBe(true);
    expect(JSON.stringify(nodes)).toContain('未知分组说明'); expect(JSON.stringify(nodes)).toContain('0');
  });

  it('原表单按钮按可见文本、aria-label、title保留真实名称，纯图标搜索不降为提交', () => {
    const parsed = parseAppPage(wrap('<form method="get" action="/"><input name="q" value="fixture"><button type="submit" aria-label="搜索帖子"><i class="fa fa-search" aria-hidden="true"></i></button><button type="submit" aria-label="搜索帖子" title="备用提示"><svg aria-hidden="true"><title>图标说明</title></svg>按可见名称搜索</button><button type="submit" aria-label="  " title="高级搜索"><svg><path d="M0 0"></path></svg></button><input type="submit" value="输入按钮名称" aria-label="输入按钮备选"><button type="submit"><i aria-hidden="true"></i></button></form>'), path);
    expect(parsed.forms).toHaveLength(1);
    expect(parsed.forms[0].buttons.map(button => button.label)).toEqual(['搜索帖子', '按可见名称搜索', '高级搜索', '输入按钮名称', '提交']);
    expect(parsed.forms[0].buttons.every(button => !button.disabled)).toBe(true);
    expect(parsed.forms[0].fields).toMatchObject([{ name: 'q', initial: 'fixture' }]);
    expect(parsed.forms[0].title).toBe('搜索帖子');
  });

  it('纯箭头分页沿用真实aria-label或title，无名称时仅按明确rel补齐方向，渲染后仍有可见名称', async () => {
    const html = wrap(`<nav class="o-pagination"><span class="o-pager-m-btn is-disabled" aria-disabled="true" aria-label="上一页">‹</span><span aria-current="page">1</span><a href="${path}&amp;url=2" rel="next" aria-label="下一页">›</a><a href="${path}&amp;url=3" rel="next" title="下一页：更多帖子">→</a><a href="${path}&amp;url=4" rel="next">»</a><a href="${path}&amp;url=0" rel="prev">«</a></nav>`);
    const paging = flat(parseAppPage(html, path).nodes).find(node => node.kind === 'navigation');
    expect(paging?.kind === 'navigation' && paging.items.map(item => [item.label, item.direction])).toEqual([['上一页', 'previous'], ['1', undefined], ['下一页', 'next'], ['下一页：更多帖子', 'next'], ['下一页', 'next'], ['上一页', 'previous']]);
    fetchMock.mockImplementation(async () => new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host); const onNavigate = vi.fn();
    await act(async () => root!.render(createElement(ForumPage, { path, user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate, onDownload: vi.fn() })));
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.is-pagination button'));
    expect(buttons.map(button => button.textContent)).toEqual(['上一页', '下一页', '下一页：更多帖子', '下一页', '上一页']);
    expect(buttons[0].disabled).toBe(true);
    await act(async () => buttons[1].click()); expect(onNavigate).toHaveBeenCalledExactlyOnceWith(path + '&url=2');
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('成员主页帖子卡片与信息流使用相同的附件摘要规则', () => {
    const preview = '![图片](oo-image:0123456789abcdef01234567.jpg){center} [下载](oo-file:demo.v1.zip)';
    const nodes = flat(parseAppPage(wrap(topic.replace('独立合成的帖子摘要', preview)), path).nodes);
    const card = nodes.find(node => node.kind === 'topic-card');
    expect(card?.kind === 'topic-card' && card.topic.summary).toBe('下载');
  });

  it('已知帖子类名缺少可选标记或改为div时，仍按唯一真实标题地址识别，不依赖数值排列', () => {
    const variants = [topic.replace(' data-topic-id="42"', ''), topic.replace(' data-topic-link', ''), topic.replace(' data-topic-id="42"', '').replace(' data-topic-link', ''), topic.replace('<article', '<div').replace('</article>', '</div>')];
    for (const html of variants) {
      const nodes = flat(parseAppPage(wrap(html), path).nodes);
      const card = nodes.find(node => node.kind === 'topic-card');
      expect(card?.kind === 'topic-card' && card.topic.href).toBe('/msg?id=42');
      expect(card?.kind === 'topic-card' && card.topic.metrics.map(metric => [metric.label, metric.value])).toEqual([['获投O币', '2'], ['浏览', '101'], ['点赞', '14'], ['回复', '11']]);
      expect(nodes.some(node => node.kind === 'metric-list')).toBe(false);
    }
  });

  it('拒绝冲突的id、站外目标、重复id参数及多个未标记标题，并保留有名称的统计', () => {
    const unmarked = topic.replace(' data-topic-id="42"', '').replace(' data-topic-link', '');
    const variants = [topic.replace('data-topic-id="42"', 'data-topic-id="43"'), topic.replace('/msg?id=42', 'https://example.org/msg?id=42'), topic.replace('/msg?id=42', '/msg?id=0'), topic.replace('/msg?id=42', '/msg?id=-42'), topic.replace('/msg?id=42', '/msg?id=42&amp;id=42'), unmarked.replace('</h2>', '<a href="/msg?id=43">第二标题</a></h2>'), topic.replace('</h2>', '<a data-topic-link href="/msg?id=42">重复标题标记</a></h2>'), topic.replace('/msg?id=42', '/msg?id=0').replace('</h2>', '<a href="/msg?id=42">不得覆盖错误标记</a></h2>')];
    for (const html of variants) {
      const nodes = flat(parseAppPage(wrap(html), path).nodes);
      expect(nodes.some(node => node.kind === 'topic-card')).toBe(false);
      const metrics = nodes.filter(node => node.kind === 'metric-list');
      expect(metrics).toHaveLength(1);
      expect(metrics[0].kind === 'metric-list' && metrics[0].entries.map(entry => entry.metric.label)).toEqual(['获投O币', '浏览', '点赞', '回复']);
      expect(JSON.stringify(nodes)).toContain('尚未识别的新资料');
    }
  });

  it('没有strong时只消费独立纯数字文本，独立指标沿用title或aria-label，未知标签不猜测', () => {
    const numericText = topic.replace(/<strong>(\d+)<\/strong>/g, '$1');
    const card = flat(parseAppPage(wrap(numericText), path).nodes).find(node => node.kind === 'topic-card');
    expect(card?.kind === 'topic-card' && card.topic.metrics.map(metric => metric.value)).toEqual(['2', '101', '14', '11']);
    const html = numericText.replace('o-topic-row', 'unknown-topic-layout').replace('title="浏览量"', 'aria-label="浏览量"').replace('title="点赞量"', 'title="真实自定义统计"');
    const nodes = flat(parseAppPage(wrap(html), path).nodes), list = nodes.find(node => node.kind === 'metric-list');
    expect(list?.kind === 'metric-list' && list.entries.map(entry => [entry.metric.label, entry.metric.value, entry.metric.kind])).toEqual([['获投O币', '2', 'coins'], ['浏览', '101', 'views'], ['真实自定义统计', '14', 'other'], ['回复', '11', 'replies']]);
  });

  it('多strong或多个文本片段不伪造数值，仍保留真实标签、原内容和指标外未知信息', () => {
    const html = '<div class="o-topic-metrics"><span class="o-metric-item" title="浏览量"><strong>101</strong><strong>202</strong><em>统计说明</em></span><span class="o-metric-item" title="回复数">11<span>22</span></span><p>指标外未知说明</p></div>';
    const nodes = flat(parseAppPage(wrap(html), path).nodes), list = nodes.find(node => node.kind === 'metric-list');
    expect(list?.kind === 'metric-list' && list.entries.map(entry => [entry.metric.label, entry.metric.value])).toEqual([['浏览', ''], ['回复', '']]);
    expect(JSON.stringify(nodes)).toContain('101'); expect(JSON.stringify(nodes)).toContain('202'); expect(JSON.stringify(nodes)).toContain('统计说明'); expect(JSON.stringify(nodes)).toContain('指标外未知说明');
  });

  it('数值包含原表单、链接或附加文本时保留内容及注册，不把内容与链接当成裸计数吞掉', () => {
    for (const content of [`<strong>101${form}</strong>`, form.replace('收藏此帖', '<strong>101</strong>'), '<a href="/user?identity=stats"><strong>101</strong></a>', '<strong><a href="/user?identity=stats">101</a></strong>', '<strong>101</strong><em>必须保留的指标说明</em>']) {
      const parsed = parseAppPage(wrap(topic.replace('<strong>101</strong>', content) + form), path), nodes = flat(parsed.nodes);
      expect(parsed.forms).toHaveLength(content.includes('<form') ? 2 : 1);
      expect(nodes.filter(node => node.kind === 'form')).toHaveLength(parsed.forms.length);
      if (content.includes('<a ')) expect(JSON.stringify(nodes)).toContain('/user?identity=stats');
      if (content.includes('<em>')) expect(JSON.stringify(nodes)).toContain('必须保留的指标说明');
      expect(JSON.stringify(nodes)).toContain('浏览');
    }
  });

  it('真实组件显示独立指标的真实名称与原表单，歧义内容保留，展示统计不生成动作按钮', async () => {
    const html = wrap('<div class="o-topic-metrics"><span class="o-metric-item" aria-label="浏览量">101</span><span class="o-metric-item" title="回复数"><strong>11</strong><strong>22</strong></span><span class="o-metric-item" title="动作关联统计"><strong>777</strong>' + form + '</span><p>指标外未知说明</p></div>');
    fetchMock.mockImplementation(async () => new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root!.render(createElement(ForumPage, { path, user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), onDownload: vi.fn() })));
    const metrics = host.querySelector('.oo-forum-metric-list')!;
    expect(Array.from(metrics.querySelectorAll('dt')).map(node => node.textContent)).toEqual(['浏览', '回复', '动作关联统计']);
    expect(metrics.querySelector('dd')?.textContent).toBe('101');
    expect(metrics.querySelectorAll('dd')[1].textContent).toContain('11'); expect(metrics.querySelectorAll('dd')[1].textContent).toContain('22');
    expect(metrics.querySelectorAll('form')).toHaveLength(1); expect(metrics.textContent).toContain('收藏此帖'); expect(metrics.textContent).toContain('指标外未知说明');
    expect(Array.from(metrics.querySelectorAll('button')).every(button => button.closest('form'))).toBe(true);
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('帖子按title识别四种统计，不按位置猜测，并保留全部标签与附加内容', () => {
    const nodes = flat(parseAppPage(fixture, path).nodes);
    const card = nodes.find((node): node is Extract<AppPageNode, { kind: 'topic-card' }> => node.kind === 'topic-card')!;
    expect(card.topic).toMatchObject({ title: '合成帖子标题', href: '/msg?id=42', author: '合成成员', level: 'Lv2', time: '2小时前' });
    expect(card.topic.metrics.map(item => [item.label, item.value])).toEqual([['获投O币', '2'], ['浏览', '101'], ['点赞', '14'], ['回复', '11']]);
    expect(card.topic.metrics[0].detail).toContain('0 人投币'); expect(card.topic.tags).toHaveLength(5);
    expect(card.topic.latestReply?.detail).toBe('最新回复于 2026-12-11 13:00');
    expect(JSON.stringify(card.children)).toContain('尚未识别的新资料');
    const reordered = flat(parseAppPage(wrap(topic.replace(/<div class="o-topic-metrics">([\s\S]*?)<\/div>/, '<div class="o-topic-metrics"><span class="o-metric-item" title="回复数"><strong>11</strong></span><span class="o-metric-item" title="浏览量"><strong>101</strong></span></div>')), path).nodes).find(node => node.kind === 'topic-card');
    expect(reordered?.kind === 'topic-card' && reordered.topic.metrics.map(item => item.kind)).toEqual(['replies', 'views']);
  });

  it('保留资料与统计真实链接、无动作统计及分页disabled/current状态', () => {
    const nodes = flat(parseAppPage(fixture, path).nodes);
    expect(nodes.find(node => node.kind === 'profile')).toMatchObject({ name: '合成成员', level: 'Lv2' });
    const stats = nodes.find(node => node.kind === 'navigation' && node.variant === 'statistics');
    expect(stats?.kind === 'navigation' && stats.items[2]).toMatchObject({ label: '收藏展示统计', value: '77', href: undefined });
    const paging = nodes.find(node => node.kind === 'navigation' && node.variant === 'pagination');
    expect(paging?.kind === 'navigation' && paging.items).toEqual([expect.objectContaining({ disabled: true, direction: 'previous' }), expect.objectContaining({ current: true, label: '1' }), expect.objectContaining({ href: path + '&view=posts&url=2', direction: 'next' })]);
    expect(JSON.stringify(paging)).toContain('共 5 页');
  });

  it('资料元信息保留直接子字段边界，不把UID与加入日期拼成一段', () => {
    const profile = flat(parseAppPage(fixture, path).nodes).find(node => node.kind === 'profile');
    expect(profile?.kind === 'profile' && profile.meta.map(field => field.map(run => run.text).join(''))).toEqual(['UID 123', '加入于 2026-12-01']);
  });

  it('仅合并完整URL相同的统计和Tab目标，保留current、独特参数、片段及未经证实的默认posts写法', () => {
    const html = wrap(`<div class="o-pf-stats"><a class="o-pf-stat" href="${path}&amp;view=posts"><strong>12</strong><span>帖子</span></a></div><nav class="o-pf-tabs"><a aria-current="page" href="/user?view=posts&amp;identity=synthetic-profile">发布的帖子</a><a href="${path}">默认帖子入口</a><a href="${path}&amp;view=posts#pinned">置顶定位</a><a href="${path}&amp;view=posts&amp;filter=hot">热门帖子</a><a href="${path}&amp;view=followers">粉丝</a></nav>`);
    const nodes = flat(parseAppPage(html, path).nodes);
    const stats = nodes.find(node => node.kind === 'navigation' && node.variant === 'statistics'), tabs = nodes.find(node => node.kind === 'navigation' && node.variant === 'profile-tabs');
    expect(stats?.kind === 'navigation' && stats.items[0]).toMatchObject({ value: '12', current: true });
    expect(tabs?.kind === 'navigation' && tabs.items.map(item => item.label)).toEqual(['默认帖子入口', '置顶定位', '热门帖子', '粉丝']);
    expect(tabs?.kind === 'navigation' && tabs.items.map(item => item.href)).toEqual([path, path + '&view=posts#pinned', path + '&view=posts&filter=hot', path + '&view=followers']);
  });

  it('只解包已知纯布局资料容器，表单与未知信息保留，有锚点或额外语义则保留分组', () => {
    const ordinary = parseAppPage(wrap(`<section class="panel o-pf-content">${topic}${form}<p>必须保留的未知说明</p></section>`), path);
    expect(ordinary.nodes.some(node => node.kind === 'group')).toBe(false);
    expect(ordinary.nodes.some(node => node.kind === 'topic-card')).toBe(true); expect(ordinary.nodes.some(node => node.kind === 'form')).toBe(true);
    expect(ordinary.forms).toHaveLength(1); expect(JSON.stringify(ordinary.nodes)).toContain('必须保留的未知说明');
    for (const attribute of ['id="profile-content"', 'aria-label="成员内容分组"', 'data-extra-context="keep"']) {
      const preserved = parseAppPage(wrap(`<section class="panel o-pf-content" ${attribute}>${topic}${form}</section>`), path);
      expect(preserved.nodes[0].kind).toBe('group'); expect(preserved.forms).toHaveLength(1);
      if (attribute.startsWith('id=')) expect(preserved.nodes[0]).toMatchObject({ anchor: 'profile-content' });
    }
  });

  it('同一资料页的桌面和移动分页模板归并，相同入口只展示一次并保留附加内容', () => {
    const duplicate = pager.replace('‹ 上一页', '上一页').replace('下一页 ›', '下一页').replace('共 5 页', '桌面附加说明');
    const nodes = flat(parseAppPage(wrap(pager + duplicate), path).nodes).filter(node => node.kind === 'navigation' && node.variant === 'pagination');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].kind === 'navigation' && nodes[0].items).toHaveLength(3);
    expect(JSON.stringify(nodes)).toContain('共 5 页'); expect(JSON.stringify(nodes)).toContain('桌面附加说明');
  });

  it('结构化卡片及资料中的原表单仍注册；被消费区域包含表单时安全回退', () => {
    const withActions = fixture.replace('</article>', form + '</article>').replace('<p class="o-pf-bio">', form + '<p class="o-pf-bio">');
    const parsed = parseAppPage(withActions, path), nodes = flat(parsed.nodes);
    expect(parsed.forms).toHaveLength(2); expect(nodes.filter(node => node.kind === 'form')).toHaveLength(2);
    expect(nodes.some(node => node.kind === 'topic-card')).toBe(true);
    const fallback = parseAppPage(wrap(topic.replace('<strong>101</strong>', '<strong>101</strong>' + form)), path);
    expect(fallback.forms).toHaveLength(1); expect(flat(fallback.nodes).some(node => node.kind === 'topic-card')).toBe(false);
    expect(JSON.stringify(fallback.nodes)).toContain('101');
  });

  it('回复卡片保留楼中楼、时间、全文与真实定位地址；未知帖子布局保持可读', () => {
    const reply = wrap('<article class="o-profile-reply-card"><div><span class="o-profile-reply-badge">楼中楼</span><a class="o-profile-reply-topic" href="/msg?id=42&amp;reply_focus=10#hui-10">原帖标题</a><time class="o-profile-reply-time" datetime="2026-12-11T12:00:00+08:00">2小时前</time></div><a class="o-profile-reply-excerpt" href="/msg?id=42&amp;reply_focus=10#hui-10">完整的合成回复</a></article>');
    expect(flat(parseAppPage(reply, path + '&view=replies').nodes).find(node => node.kind === 'reply-card')).toMatchObject({ badge: '楼中楼', excerpt: '完整的合成回复', href: '/msg?id=42&reply_focus=10#hui-10', time: '2小时前' });
    const unknown = parseAppPage(wrap('<article><h2>未知结构</h2><p>保留原始数字 42 与说明</p></article>'), path);
    expect(JSON.stringify(unknown.nodes)).toContain('保留原始数字 42 与说明'); expect(unknown.status).toBe('ready');
  });

  it('真实组件渲染带名统计和可用按钮，统计不伪造成按钮，分页原样导航', async () => {
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    const onNavigate = vi.fn();
    await act(async () => root!.render(createElement(ForumPage, { path, user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate, onDownload: vi.fn() })));
    expect(host.querySelectorAll('.oo-forum-topic')).toHaveLength(1); expect(host.querySelectorAll('.oo-forum-topic-tags button')).toHaveLength(5);
    expect(host.querySelectorAll('.oo-forum-profile-meta > .oo-forum-meta-field')).toHaveLength(2);
    expect(host.querySelector('.oo-forum-profile-meta')?.textContent).toBe('UID 123· 加入于 2026-12-01');
    expect(host.querySelector('.is-profile-tabs')).toBeNull(); expect(host.querySelector('.oo-forum-topic')?.closest('.oo-forum-group')).toBeNull();
    expect(host.querySelectorAll('.oo-forum-topic-metrics button')).toHaveLength(0);
    expect(host.querySelector('.oo-forum-topic-metrics')?.textContent).toContain('获投O币2获投 2 O币（0 人投币）');
    expect(host.querySelector('.is-statistics')?.textContent).toContain('77收藏展示统计');
    expect(Array.from(host.querySelectorAll<HTMLButtonElement>('.is-statistics button')).some(button => button.textContent?.includes('77'))).toBe(false);
    const pager = host.querySelector('.is-pagination')!;
    expect(pager.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true); expect(pager.querySelector('[aria-current="page"]')?.textContent).toBe('1');
    await act(async () => Array.from(pager.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('下一页'))!.click());
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith(path + '&view=posts&url=2');
    await act(async () => host!.querySelector<HTMLButtonElement>('[aria-label="阅读：合成帖子标题"]')!.click());
    expect(onNavigate).toHaveBeenLastCalledWith('/msg?id=42');
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('明确的查看回复按钮使用精确回复地址，正文为预览，不同主题目标保留独立按钮', async () => {
    const reply = wrap('<article class="o-profile-reply-card"><a class="o-profile-reply-topic" href="/msg?id=42">原主题标题</a><a class="o-profile-reply-excerpt" href="/msg?id=42&amp;reply_focus=10#hui-10">完整回复预览</a></article>');
    fetchMock.mockImplementation(async () => new Response(reply, { headers: { 'Content-Type': 'text/html' } }));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host); const onNavigate = vi.fn();
    await act(async () => root!.render(createElement(ForumPage, { path: path + '&view=replies', user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate, onDownload: vi.fn() })));
    expect(host.querySelector('.oo-forum-reply-preview')?.textContent).toContain('完整回复预览'); expect(host.querySelector('.oo-forum-reply-preview button')).toBeNull();
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-forum-reply-actions button'));
    await act(async () => buttons.find(button => button.textContent === '查看回复')!.click());
    expect(onNavigate).toHaveBeenLastCalledWith('/msg?id=42&reply_focus=10#hui-10');
    await act(async () => buttons.find(button => button.textContent === '查看主题')!.click());
    expect(onNavigate).toHaveBeenLastCalledWith('/msg?id=42');
  });
});
