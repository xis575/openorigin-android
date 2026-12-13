import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHome, parsePosts } from '../lib/forum';
import { parseAppPage, type AppPageNode } from '../lib/app-page';
import { DiscoverUpdates, FeedTools } from './DiscoverUpdates';
import { GuideSection, FeedbackCard } from './CommunityCards';
import LanguagePage from './LanguagePage';

let host: HTMLDivElement, root: Root;
const open = vi.fn();
beforeEach(() => {
  open.mockReset();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(label) || b.getAttribute('aria-label') === label);
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}
const jump = '<div class="o-pagination"><form class="o-page-jump"><input type="number" name="url" value="2" min="1" max="7"></form></div>';
const listing = '<section class="o-topic-panel"><nav class="o-topic-tabs"><a href="/search?sosuo=Ai">最新发布</a><a href="/search?sosuo=Ai&amp;order=views">最多浏览</a><a href="https://else.example/">外部</a></nav><p class="o-forum-empty">没有帖子</p></section>';

it('发现：显示公告和回复摘录，保留回复定位而不引入站外地址', async () => {
  const home = parseHome('<main><a class="o-board-card" href="/?view=list&amp;section=3"><span class="o-board-name">作品</span></a>' +
    '<span class="o-home-notice-text">维护时间</span><section id="home-replies"><a class="o-latest-row" href="/msg?id=9&amp;reply_focus=13#reply-13">' +
    '<span class="o-latest-title">合成标题</span><span class="o-latest-reply-author">作者：</span><span class="o-latest-reply-text">摘录</span></a>' +
    '<a class="o-latest-row" href="https://example.test/msg?id=9"><span class="o-latest-title">假目标</span></a></section></main>');
  expect(home.recentReplies).toHaveLength(1);
  await act(async () => root.render(h(DiscoverUpdates, { home, open })));
  await click('社区公告');
  expect(host.textContent).toContain('维护时间');
  await click('最新回复');
  expect(host.textContent).not.toContain('维护时间');
  await click('摘录');
  expect(open).toHaveBeenCalledWith('/msg?id=9&reply_focus=13#reply-13');
  await click('风云榜');
  expect(open).toHaveBeenCalledWith('/?view=ranks');
});

it('搜索页排序使用真实地址，跳页保留原关键词、全部筛选及排序', async () => {
  const controls = parsePosts(listing + jump, '/search?sosuo=Ai&attach=1&order=views&url=2');
  await act(async () => root.render(h(FeedTools, { controls, open })));
  expect(host.textContent).not.toContain('外部');
  expect(host.querySelector('[aria-pressed=true]')?.textContent).toBe('最多浏览');
  await click('最新发布');
  expect(open).toHaveBeenCalledWith('/search?sosuo=Ai');
  await click('跳转页码');
  for (const value of ['9','7']) {
    host.querySelector('input')!.value = value;
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })); });
  }
  expect(open).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenLastCalledWith('/search?sosuo=Ai&attach=1&order=views&url=7');
  expect(host.querySelector('form')).toBeNull();
  expect(parsePosts(listing + jump.replace('max="7"', 'max="0"')).jump).toBeUndefined();
});

it('社区规则可折叠并保留原文申诉入口', async () => {
  const model = parseAppPage('<main><section class="o-about-section"><h2 id="about-feedback">反馈与申诉</h2><a href="/appeal">本人申诉</a></section></main>', '/about#about-feedback');
  const card = model.nodes[0];
  if (card.kind !== 'guide-section') throw Error('no guide');
  expect(card.children[0]).toMatchObject({kind:'link',href:'/appeal'});
  await act(async () => root.render(h(GuideSection, { data: card, path: model.sourcePath, children:'本人申诉' })));
  expect(host.querySelector('details')?.open).toBe(true);
  await act(async () => host.querySelector('summary')!.click());
  expect(host.querySelector('details')?.open).toBe(false);
});

it('反馈卡不再只显示裸数字，作者、支持和讨论均有站点依据', async () => {
  const model = parseAppPage('<main><div data-feedback-box><ol><li id="feedback-3" data-feedback-item="3" class="o-feedback-item">' +
    '<a class="o-feedback-vote" href="/login"><span>5</span></a><p class="o-feedback-text"><span data-fb-badge>待处理</span>反馈内容</p>' +
    '<div class="o-feedback-meta"><a class="o-feedback-author" href="/user?identity=abc">某人</a><time>刚刚</time>' +
    '<button data-feedback-thread-toggle="3">讨论 2</button><span data-fb-staff-replied>站主已回复</span></div></li></ol></div></main>','/#home-feedback');
  const children = (model.nodes[0] as { children: AppPageNode[] }).children;
  const row = children[0];
  if (row.kind !== 'feedback-card') throw Error('missing feedback');
  expect(row.children.filter(item=>item.kind==='discussion')).toHaveLength(1);
  expect(row.children.filter(item=>item.kind==='link')).toHaveLength(0);
  await act(async () => root.render(h(FeedbackCard, { data:row,open,children:'反馈内容' })));
  expect(host.textContent).toContain('待处理');
  await click('登录后支持');
  expect(open).toHaveBeenCalledWith('/login');
  await click('某人');
  expect(open).toHaveBeenLastCalledWith('/user?identity=abc');
});

it('语言过滤不能自动切换语言，清除恢复所有选项', async () => {
  await act(async () => root.render(h(LanguagePage,{onBack:vi.fn()})));
  const input = host.querySelector('input[type=search]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'japan');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  expect(host.querySelectorAll('input[type=radio]')).toHaveLength(1);
  expect(host.querySelector('input:checked')).toBeNull();
  await click('清空搜索');
  expect(host.querySelectorAll('input[type=radio]')).toHaveLength(12);
  expect(host.querySelector<HTMLInputElement>('input:checked')?.value).toBe('chinese_simplified');
});
