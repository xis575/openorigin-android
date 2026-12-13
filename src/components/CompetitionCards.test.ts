import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseAppPage } from '../lib/app-page';
import { VisitedTopicsProvider } from '../lib/visited';
import ForumPage from './ForumPage';

vi.mock('konsta/react', () => ({ Button: ({ children }: ComponentProps<'button'>) => createElement('button', null, children) }));
let host: HTMLDivElement, root: Root;
const onNavigate = vi.fn(), onSelectSection = vi.fn(), scrollTo = vi.fn();
const originalScroll = HTMLElement.prototype.scrollTo;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  HTMLElement.prototype.scrollTo = scrollTo;
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  HTMLElement.prototype.scrollTo = originalScroll;
  localStorage.removeItem('oo_android_visited_v1:guest');
  vi.unstubAllGlobals();
});

async function show(html: string, path: string) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { headers: { 'Content-Type': 'text/html' } })));
  const children = createElement(ForumPage, { path, user: null, onBack: vi.fn(), onLogin: vi.fn(), onDownload: vi.fn(), onNavigate, onSelectSection });
  await act(async () => root.render(createElement(VisitedTopicsProvider, { profile: null, children })));
}
function button(selector: string) {
  const found = host.querySelector<HTMLButtonElement>(selector);
  expect(found, selector).not.toBeNull();
  return found!;
}

const home = '<main class="o-home"><h1>无关首页标题</h1><section>无关首页列表</section><div id="home-ranks">风云榜</div>' +
  '<div class="o-home-ranks">' + ['近一个月热度', '24 小时讨论热度榜'].map((label, index) =>
    '<section class="o-rank-panel"><div class="o-rank-head"><h2>' + label + '</h2><span>Top 8</span></div>' +
    '<ol class="o-rank-list"><li><span class="o-rank-no">1</span><a class="o-rank-main" href="/msg?id=' + (11 + index) + '">' +
    '<span class="o-rank-title">主题 ' + index + '</span><span class="o-rank-meta"><span class="o-avatar"><img src="/avatar.png"></span>' +
    '<span class="o-meta-copy">作者 · 热度 38</span></span></a></li></ol></section>').join('') +
  '</div><form><button>无关表单</button></form></main>';

it('当前风云榜入口隔离整页 HTML、分栏切换、已读和打开帖子', async () => {
  localStorage.setItem('oo_android_visited_v1:guest', '["11"]');
  await show(home, '/?view=ranks');
  expect(host.querySelector('.oo-forum-toolbar strong')?.textContent).toBe('风云榜');
  expect(host.textContent).not.toContain('无关');
  expect(host.querySelectorAll('[role=tab]')).toHaveLength(2);
  expect(button('.oo-rank-entry button').textContent).toContain('主题 0');
  expect(host.querySelector('.oo-rank-entry .oo-topic-read')).not.toBeNull();
  expect(host.querySelector('.oo-rank-entry img')?.getAttribute('src')).toBe('https://openorigin.link/avatar.png');
  await act(async () => { button('[role=tab][aria-selected=true]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
  expect(button('[role=tab][aria-selected=true]').textContent).toBe('24 小时讨论热度榜');
  expect(host.querySelector('.oo-topic-read')).toBeNull();
  await act(async () => button('.oo-rank-entry button').click());
  expect(onNavigate).toHaveBeenCalledWith('/msg?id=12');
  expect(onSelectSection).not.toHaveBeenCalled();
  expect(parseAppPage(home, '/#home-ranks').forms).toHaveLength(0);
});

it('旧用户榜保持原面板选中态、奖牌、称号、分数及成员入口', async () => {
  await show('<main><section data-rank-card="all"><h2>全站榜</h2><button data-rank-tab="posts">发帖榜</button>' +
    '<button data-rank-tab="replies" aria-selected="true">评论榜</button><ol data-rank-panel="posts" hidden><li>另一组</li></ol>' +
    '<ol data-rank-panel="replies"><li class="o-ranks-row"><span class="o-rank-medal" title="第 1 名"></span>' +
    '<a class="o-ranks-user" href="/user?identity=opaque"><span class="o-ranks-user-line"><strong>甲</strong><span class="o-role">管理员</span></span>' +
    '<span class="o-ranks-score"><strong>99</strong><small>条</small></span></a></li></ol></section></main>', '/?view=ranks');
  expect(host.querySelector('.oo-rank-position')?.textContent).toBe('1');
  expect(host.querySelector('.oo-rank-score')?.textContent).toBe('99条');
  expect(host.textContent).toContain('管理员');
  expect(host.textContent).not.toContain('另一组');
  await act(async () => button('.oo-rank-entry button').click());
  expect(onNavigate).toHaveBeenCalledWith('/user?identity=opaque');
});

const eventHtml = '<main><nav class="o-event-scope-chips"><a class="o-event-scope-chip is-current" href="/events?s=demo"><span class="o-event-scope-tag">全站</span><span>本期</span></a>' +
  '<a class="o-event-scope-chip" href="/events?s=board">板块</a></nav>' +
  '<section class="o-event-hero"><div class="o-event-hero-top"><span class="o-event-status">进行中</span><span class="o-event-dates">12月18日</span></div>' +
  '<h1>活动</h1><a href="/add?event=demo">立即投稿参与</a><button aria-controls="info">活动说明</button><div id="info" hidden>不重复</div></section>' +
  '<article class="o-podium-card"><span class="o-podium-rank">第一名</span><span class="o-podium-prize">80积分+<img aria-hidden="true" src="/coin.png">30O币</span>' +
  '<a class="o-podium-topic" href="/msg?id=15">作品</a></article><nav class="o-event-sorts">' +
  '<a class="o-event-sort-btn is-active" href="/events?s=demo">综合排名</a><a class="o-event-sort-btn" href="/events?s=demo&amp;sort=coins">投币最多</a></nav>' +
  '<ol><li class="o-event-row"><a class="o-event-row-title" href="/msg?id=15">作品</a><div class="o-event-row-meta">' +
  '<span class="o-meta-chip o-metric-ob"><img src="/coin.png" aria-hidden="true">5 O币</span></div>' +
  '<a class="o-event-row-author" href="/user?identity=a">作者甲</a><a href="/about">其它入口</a>' +
  '<form method="get"><button>额外表单</button></form></li></ol></main>';

it('活动多范围、规则、投稿、奖励和指标保持独立操作；排序不压入历史或回到顶部', async () => {
  await show(eventHtml, '/events');
  expect(host.querySelector('.oo-event-overview details')?.textContent).toContain('不重复');
  expect(host.querySelector('.oo-event-entry header')?.textContent).toContain('80积分+30O币');
  expect(host.querySelector('.oo-event-metrics svg')).toBeTruthy();
  expect(host.textContent).toContain('5 O币');
  expect(host.querySelector('.oo-event-entry .oo-forum-link')?.textContent).toContain('其它入口');
  expect(host.querySelector('.oo-event-entry form')).not.toBeNull();
  await act(async () => button('.oo-event-overview .oo-forum-link').click());
  expect(onNavigate).toHaveBeenCalledWith('/add?event=demo');
  await act(async () => button('.oo-event-author').click());
  expect(onNavigate).toHaveBeenCalledWith('/user?identity=a');
  await act(async () => button('.oo-event-post').click());
  expect(onNavigate).toHaveBeenCalledWith('/msg?id=15');
  await act(async () => button('.is-event-scope button').click());
  expect(onSelectSection).toHaveBeenCalledWith('/events?s=board');
  await act(async () => button('.is-event-sorts button').click());
  expect(onSelectSection).toHaveBeenCalledWith('/events?s=demo&sort=coins');
  scrollTo.mockClear();
  await show(eventHtml, '/events?s=demo&sort=coins');
  expect(scrollTo).not.toHaveBeenCalled();
});

it('未知目标、下载和其他普通链接不冒充作品', () => {
  const page = parseAppPage('<main><ol><li class="o-event-row"><a class="o-event-row-title" href="/msg?id=1&amp;id=2">冲突</a></li>' +
    '<li class="o-event-row"><a class="o-event-row-title" download href="/msg?id=8">下载</a></li>' +
    '<li class="o-event-row"><a class="o-event-row-title" href="https://example.test/msg?id=1">外链</a></li></ol></main>', '/events');
  expect(JSON.stringify(page.nodes)).not.toContain('event-entry');
  expect(JSON.stringify(page.nodes)).toContain('"download":true');
  expect(JSON.stringify(page.nodes)).toContain('"external":true');
});
