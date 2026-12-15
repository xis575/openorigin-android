import { describe, expect, it } from 'vitest';
import { localForumPath, resolveAppDestination, type AppDestination } from './app-navigation';
import { forumRoutes, knownSections, postsPath } from './forum';

describe('论坛真实按钮 href 映射到 App 目的地', () => {
  const routes: Record<keyof typeof forumRoutes, AppDestination> = {
    login: { kind: 'login' }, register: { kind: 'register', path: '/register' },
    notice: { kind: 'inbox', inbox: 'notifications' }, create: { kind: 'editor', path: '/add' },
    events: { kind: 'page', path: '/events' }, ranks: { kind: 'page', path: '/?view=ranks' },
    about: { kind: 'page', path: '/about' }, footprints: { kind: 'page', path: '/account' },
    account: { kind: 'page', path: '/account' }, wardrobe: { kind: 'page', path: '/wardrobe' },
    appeal: { kind: 'page', path: '/appeal' }, invites: { kind: 'page', path: '/account?view=invites' },
    letters: { kind: 'inbox', inbox: 'letters' }, staff: { kind: 'inbox', inbox: 'staff' },
    feedback: { kind: 'page', path: '/#home-feedback' }, treasure: { kind: 'page', path: '/__openorigin_app__/treasure' }, fullSite: { kind: 'home' },
  };

  it.each(Object.entries(forumRoutes))('静态入口 %s 保持内部映射', (key, href) => {
    expect(resolveAppDestination(href)).toEqual(routes[key as keyof typeof forumRoutes]);
  });

  it.each(['/ai-news', '/ai-news?cat=model&q=OpenAI&page=2', '/__openorigin_app__/treasure', '/__openorigin_app__/language'])('新增社区功能复用内容页历史：%s', path => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'page', path });
  });

  it.each(knownSections)('板块 $name / $id 使用 App 帖子列表', section => {
    const href = postsPath({ section: section.id });
    expect(resolveAppDestination(href)).toEqual({ kind: 'feed', path: href });
  });

  it.each(['replies', 'day', 'hot', 'heat', 'featured'] as const)('频道 %s 保留不同排序参数', order => {
    const href = postsPath({ order });
    expect(resolveAppDestination(href)).toEqual({ kind: 'feed', path: href });
    expect(new URL(href, 'https://openorigin.link').searchParams.get('order')).toBe(order);
  });

  it.each([
    '/search?sosuo=Agent&scope=all&attach=1',
    '/search?sosuo=%E6%A8%A1%E5%9E%8B&author=sample&level=public&section=11',
    '/?view=list&section=11&tags%5B0%5D=135',
    '/?view=list&section=3&url=2',
  ])('搜索、标签和分页保留完整参数：%s', path => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'feed', path });
  });

  it.each([
    ['/msg?id=42', 'reader'], ['/msg?id=42#post-comments', 'reader'],
    ['/msg?id=42#reply-8', 'reader'], ['/register?status=1', 'register'],
    ['/register?new=1', 'register'], ['/add?section=11', 'editor'], ['/edit?id=42', 'editor'],
    ['/user?identity=member42', 'page'], ['/user?identity=member42&view=following', 'page'],
    ['/user?identity=member42&view=saved', 'page'], ['/user?identity=member42&view=history', 'page'],
    ['/user?identity=member42&view=replies', 'page'], ['/attachment?id=93', 'page'],
    ['/events?url=2', 'page'], ['/account?view=invites', 'page'],
    ['/setup?welcome=1', 'page'], ['/github', 'page'], ['/governance', 'page'],
    ['/unknown-forum-feature?view=all#form', 'page'],
  ] as const)('保留论坛路径 %s → %s', (path, kind) => {
    expect(resolveAppDestination(path)).toEqual({ kind, path });
  });

  it.each(['/msg', '/msg?id=0', '/msg?id=-1', '/msg?id=42x'])('无有效帖子 ID 仍是内部页面：%s', path => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'page', path });
  });

  it.each([
    ['/notice', 'notifications'], ['/notice?view=staff', 'staff'],
    ['/notice?view=letters', 'letters'], ['/notice?view=letters&url=2', 'letters'],
    ['/notice?kind=system&read=no', 'notifications'], ['/notice?view=notifications&category=reply&url=2', 'notifications'],
    ['/notice?view=staff&filter=unread&url=2', 'staff'], ['/notice?view=staff&id=', 'staff'],
    ['/notice?view=unknown', 'notifications'],
  ] as const)('消息列表 %s → %s', (path, inbox) => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'inbox', inbox });
  });

  it.each([
    '/notice?view=staff&id=701', '/notice?view=staff&id=702#answer',
    '/notice?id=18', '/notice?view=notifications&message_id=19', '/notice?case_id=20&kind=system',
    '/notice?view=staff&staff_message_id=21', '/notice#message-54', '/notice?view=staff#staff-22',
  ])('通知详情直达原始地址，不退回消息列表：%s', path => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'page', path });
  });

  it.each([
    '/notice?view=letters&id=42',
    '/notice?view=letters&peer=member42',
    '/notice?view=letters&conversation_ref=opaque-test#latest',
    '/notice?view=letters&cursor=real-link-only', '/notice?view=letters#latest',
  ])('实际私信会话链接进入 App 会话：%s', path => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'thread', path });
  });

  it('显式 thread 模式可打开无会话参数的发私信入口', () => {
    expect(resolveAppDestination('/notice?view=letters', 'thread')).toEqual({ kind: 'thread', path: '/notice?view=letters' });
  });

  it.each(['/msg?id=42#post-comments', '/notice?view=letters', '/register?status=1', '/search?sosuo=Agent', '/'])('更多 page 模式留在 App 内容页：%s', path => {
    expect(resolveAppDestination(path, 'page')).toEqual({ kind: 'page', path });
  });

  it.each(['settings', 'tools', 'about'] as const)('本地 %s 入口不请求论坛网页', screen => {
    expect(resolveAppDestination(`/__openorigin_app__/${screen}`)).toEqual({ kind: 'local', screen });
    expect(resolveAppDestination(`/__openorigin_app__/${screen}`, 'page')).toEqual({ kind: 'local', screen });
  });
  it.each(['/account?view=wallet', '/account?view=wallet#ob-ledger-history', 'https://openorigin.link/account?view=wallet'])('钱包链接始终打开 App 钱包：%s', path => {
    expect(resolveAppDestination(path)).toEqual({ kind: 'local', screen: 'wallet' });
    expect(resolveAppDestination(path, 'page')).toEqual({ kind: 'local', screen: 'wallet' });
  });
});

describe('App 路由只接收论坛同源 URL', () => {
  it('绝对链接、默认443端口和本地路径保持相同目的地', () => {
    const expected = { kind: 'reader', path: '/msg?id=42#reply-8' };
    expect(resolveAppDestination('https://openorigin.link/msg?id=42#reply-8')).toEqual(expected);
    expect(resolveAppDestination('https://OPENORIGIN.LINK:443/msg?id=42#reply-8')).toEqual(expected);
    expect(localForumPath('https://openorigin.link/msg?id=42#reply-8')).toBe('/msg?id=42#reply-8');
    expect(localForumPath('/account?view=invites')).toBe('/account?view=invites');
  });

  it.each([
    'http://openorigin.link/msg?id=42', 'https://openorigin.link:8443/msg?id=42',
    'https://openorigin.link.example.com/msg?id=42', 'https://evil-openorigin.link/msg?id=42',
    '//example.com/msg?id=42', 'https://media.openorigin.link/msg?id=42',
    'https://user:password@openorigin.link/msg?id=42', 'https://openorigin.link@evil.example/msg?id=42',
    'javascript:alert(1)', 'data:text/html,hello', 'file:///sdcard/file.html',
  ])('拒绝危险或伪装路由：%s', path => {
    expect(() => resolveAppDestination(path)).toThrow();
    expect(() => resolveAppDestination(path, 'page')).toThrow();
    expect(() => localForumPath(path)).toThrow();
  });
});
