import { act, createElement as h, Fragment, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FeedPostCard from '../components/FeedPostCard';
import ForumTopicCard from '../components/ForumTopicCard';
import PostReader from '../components/PostReader';
import { VisitedTopicsProvider } from './visited';

vi.mock('konsta/react', () => ({ Button: ({ children }: { children: ReactNode }) => h('button', null, children) }));

const guestKey = 'oo_android_visited_v1:guest';
const memberA = '/user?identity=fixture-a', memberB = '/user?identity=fixture-b';
const post = { id: '42', href: '/msg?id=42', title: '测试帖子', tags: [] };
const topic = { ...post, href: '/msg?reply_focus=9&id=42#hui-9', badges: [], metrics: [] };
const body = '<div class="o-op-body"><div class="o-content">测试正文</div></div>';
const article = (content = body) => '<article class="o-op-card"><header class="o-post-header"><h1>测试帖子</h1></header>' + content + '</article><section id="post-comments"></section>';
const html = (value: string) => new Response(value, { headers: { 'Content-Type': 'text/html' } });
const request = vi.fn<typeof fetch>();
const noop = () => {};
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', noop);
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: noop });
  localStorage.clear();
  request.mockReset().mockImplementation(async () => html(article()));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function show(profile: string | null | undefined, path?: string, active = true) {
  const user = profile ? { profileUrl: profile, name: '测试用户' } : null;
  const children = h(Fragment, null,
    h(FeedPostCard, { post, onOpen: noop, onShare: noop }),
    h(ForumTopicCard, { topic, onNavigate: noop }),
    path && h(PostReader, { path, user, active, onBack: noop, onLogin: noop }),
  );
  await act(async () => root.render(h(VisitedTopicsProvider, { profile, children })));
}

const badges = () => host.querySelectorAll('.oo-cool-post.is-visited .oo-topic-read');

describe('帖子已读与账号隔离', () => {
  it('打开正文即同步信息流和个人页；关闭、重挂载、带回复锚点均保持，未新增请求', async () => {
    await show(null);
    expect(badges()).toHaveLength(0);
    await show(null, post.href);
    expect(host.querySelector('.oo-reader-body')?.textContent).toBe('测试正文');
    expect(badges()).toHaveLength(2);
    await show(null);
    expect(badges()).toHaveLength(2);
    await act(async () => root.render(null));
    await show(null);
    expect(badges()).toHaveLength(2);
    expect(host.querySelectorAll('[aria-label="阅读：测试帖子 · 已读"]')).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]?.method || 'GET').toBe('GET');
  });

  it.each([
    ['锁帖', article(body + '<section class="o-locked-content"><h2>等级受限</h2></section>'), post.href],
    ['仅评论', article('<div class="o-op-page-banner"><a href="?id=42">返回正文</a></div>'), post.href + '&reply_page=2'],
    ['登录页', '<form action="/actions/login"></form>', post.href],
    ['异常结构', '<article>帖子不存在</article>', post.href],
    ['加载失败', '', post.href],
  ])('%s 不记已读', async (_, source, path) => {
    request.mockResolvedValueOnce(source ? html(source) : new Response('', { status: 404 }));
    await show(null, path);
    expect(badges()).toHaveLength(0);
    expect(localStorage.getItem(guestKey)).toBeNull();
  });

  it('身份未确定、切到不同账号和游客不共用记录，新账号无法查看时也不误标', async () => {
    await show(memberA, post.href);
    expect(badges()).toHaveLength(2);
    request.mockResolvedValueOnce(html(article('<section class="o-locked-content"><h2>无权查看</h2></section>')));
    await show(memberB, post.href);
    expect(badges()).toHaveLength(0);
    await show(null);
    expect(badges()).toHaveLength(0);
    await show(null, post.href);
    expect(badges()).toHaveLength(2);
    await show(undefined);
    expect(badges()).toHaveLength(0);
    await show(memberA + '&view=posts');
    expect(badges()).toHaveLength(2);
    await show(memberB);
    expect(badges()).toHaveLength(0);
  });

  it('退出登录时旧账号正文和迟到的请求不记到游客，重新登录只恢复已读过的帖子', async () => {
    await show(memberA, post.href);
    expect(badges()).toHaveLength(2);
    request.mockResolvedValueOnce(html('<form action="/actions/login"></form>'));
    await show(null, post.href);
    expect(badges()).toHaveLength(0);
    expect(localStorage.getItem(guestKey)).toBeNull();

    let finish!: (response: Response) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await show(memberA, '/msg?id=43');
    await show(null);
    await act(async () => finish(html(article())));
    expect(localStorage.getItem(guestKey)).toBeNull();
    await show(memberA);
    expect(badges()).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem('oo_android_visited_v1:member:fixture-a')!)).toEqual(['42']);
  });

  it('被遮挡时不误标，恢复可见后写入；存储损坏或受限仍可在列表即时显示', async () => {
    localStorage.setItem(guestKey, '{invalid');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('存储不可用'); });
    await show(null, post.href, false);
    expect(badges()).toHaveLength(0);
    await show(null, post.href, true);
    await show(null);
    expect(badges()).toHaveLength(2);
  });

  it('仅保留最近 600 个不同帖子，重读会提升顺序，其他帖子不受影响', async () => {
    localStorage.setItem(guestKey, JSON.stringify(Array.from({ length: 600 }, (_, index) => String(index + 1))));
    await show(null, post.href);
    await show(null, '/msg?id=601');
    const ids: string[] = JSON.parse(localStorage.getItem(guestKey)!);
    expect(ids).toHaveLength(600);
    expect(ids).not.toContain('1');
    expect(ids.slice(-2)).toEqual(['42', '601']);
    expect(new Set(ids).size).toBe(600);
    expect(badges()).toHaveLength(2);
  });
});
