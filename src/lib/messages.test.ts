import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMessageInbox, parseMessageInbox, type MessageKind } from './messages';

// Independently authored, minimal fixtures use selectors published by the forum.
// Anonymous GET /notice was observed to finish at /login with data-page="login".
// These tests do not claim to contain an authenticated production response.
const loginPage = `<html><head><title>登录 · openorigin</title></head>
  <body data-page="login"><main><form action="/actions/login" method="post">
  <label for="identity">邮箱 / UID</label><input id="identity" name="identifier">
  <input name="password" type="password"><button type="submit">登录</button>
  </form></main></body></html>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('消息中心真实页面边界', () => {
  it('识别匿名访问消息后返回的登录页，不将它展示为消息空列表', () => {
    const result = parseMessageInbox(loginPage, 'notifications');
    expect(result).toMatchObject({ status: 'guest', kind: 'notifications', sourcePath: '/notice', items: [] });
    expect(result.emptyTitle).toBeUndefined();
    expect(result.nextUrl).toBeUndefined();

    const formOnly = parseMessageInbox('<body><form action="/actions/login"><input name="password" type="password"></form></body>', 'letters');
    expect(formOnly.status).toBe('guest');
  });

  it('读取匿名重定向后的页面只发送 GET，并保留同源会话设置', async () => {
    const request = vi.fn().mockResolvedValue({
      ok: true, status: 200, redirected: true,
      url: 'https://openorigin.link/login',
      headers: new Headers({ 'content-type': 'text/html; charset=UTF-8' }),
      text: async () => loginPage,
    });
    vi.stubGlobal('fetch', request);

    const result = await loadMessageInbox('notifications');
    expect(result.status).toBe('guest');
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/notice')).toBe(true);
    expect(options.credentials).toBe('same-origin');
    expect(options.method || 'GET').toBe('GET');
    expect(options.body).toBeUndefined();
  });

  it('服务器返回 401 时要求登录，不读取或生成消息', async () => {
    const readBody = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 401, ok: false, text: readBody }));
    const result = await loadMessageInbox('staff');
    expect(result).toMatchObject({ status: 'guest', items: [], sourcePath: '/notice?view=staff' });
    expect(readBody).not.toHaveBeenCalled();
  });

  it.each([
    ['notifications', '<div class="o-message-empty"><h2>暂无通知</h2><p>目前没有通知。</p></div>', '暂无通知', '目前没有通知。'],
    ['staff', '<div class="o-message-empty"><h2>暂无站务消息</h2><p>暂时没有站务通知。</p></div>', '暂无站务消息', '暂时没有站务通知。'],
    ['letters', '<div class="o-dm-contacts-empty"><p>暂无近期会话</p><small>可以与其他用户开始交流。</small></div>', '暂无近期会话', '可以与其他用户开始交流。'],
  ] as const)('只有明确的 %s 空状态标记才展示空列表', (kind, html, title, detail) => {
    expect(parseMessageInbox(html, kind)).toMatchObject({ status: 'ready', items: [], emptyTitle: title, emptyDetail: detail });
  });

  it('未知认证后布局、维护页或无法识别的消息行保留完整消息入口', () => {
    const samples = [
      '<body data-page="notice"><main class="o-message-panel"><p>新版本布局</p></main></body>',
      '<html><title>Maintenance</title><body>稍后恢复</body></html>',
      '<body data-page="notice"><article class="o-message-item"><p>没有可识别标题</p></article></body>',
    ];
    for (const html of samples) {
      const result = parseMessageInbox(html, 'notifications');
      expect(result.status).toBe('unsupported');
      expect(result.items).toEqual([]);
      expect(result.emptyTitle).toBeUndefined();
    }
  });

  it('提取私信联系人、预览、时间、真实未读标记与安全头像', () => {
    const html = `<aside class="o-dm-contacts"><div class="o-dm-contact-list">
      <a class="o-dm-contact" href="/notice?view=letters&amp;peer=member42">
        <span class="o-avatar"><img src="https://media.openorigin.link/avatars/member42.png"></span>
        <div class="o-dm-contact-body"><strong>社区用户</strong><time>昨天 18:30</time>
        <p>你好，想交流一下模型部署。</p><span class="o-dm-unread-badge">2</span></div>
      </a>
      <a class="o-dm-contact" href="/notice?view=letters&amp;peer=member43"><strong>另一位用户</strong><p>已收到</p><span class="o-dm-unread-badge">0</span></a>
      </div><nav class="o-pagination"><a rel="next" href="/notice?view=letters&amp;url=2">下一页</a></nav></aside>`;
    const result = parseMessageInbox(html, 'letters');
    expect(result.status).toBe('ready');
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      title: '社区用户', author: '社区用户', body: '你好，想交流一下模型部署。',
      href: '/notice?view=letters&peer=member42', time: '昨天 18:30',
      avatar: 'https://media.openorigin.link/avatars/member42.png', unread: true, unreadLabel: '2',
    });
    expect(result.items[1].unread).toBe(false);
    expect(result.nextUrl).toBe('/notice?view=letters&url=2');
  });

  it('提取通知正文和目标帖子，不在解析期间执行页面脚本或标记已读', () => {
    const execute = vi.fn();
    vi.stubGlobal('__messageScriptProbe', execute);
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const result = parseMessageInbox(`<article id="notice-19" class="o-message-item is-unread">
      <header><h2><a href="/msg?id=42&amp;reply_focus=19#reply-19">有人回复了你的帖子</a></h2>
      <div><time>3 分钟前</time><span class="o-message-unread">未读</span></div></header>
      <div class="o-message-body">回复内容 &lt;示例&gt;</div>
      <form action="/actions/community" method="post"><input name="action" value="message_read"></form>
      </article><script>window.__messageScriptProbe()</script>`, 'notifications');
    expect(result.items[0]).toMatchObject({
      id: 'notice-19', title: '有人回复了你的帖子', body: '回复内容 <示例>',
      href: '/msg?id=42&reply_focus=19#reply-19', time: '3 分钟前', unread: true, unreadLabel: '未读',
    });
    expect(execute).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['/account?view=cases&case_id=42#case-42', '/appeal?id=38#answer', '/notice?view=staff&id=71'])('保留站务消息的实际目的地 %s', href => {
    const row = '<article class="o-message-item" data-message-id="98"><h2>本人站务案件有更新</h2>' +
      '<div class="o-message-body"><a href="/msg?id=30">正文链接</a></div>' +
      '<p class="o-message-actions"><a href="' + href + '">查看详情 →</a></p></article>';
    const item = parseMessageInbox(row, 'notifications').items[0];
    expect(item).toMatchObject({ caseUpdate: true, messageId: '98', href });
  });

  it('站务列表、追踪参数和消息锚点不会抢占本条案件链接，时间只取本人通知', () => {
    const html = '<article class="o-message-item"><h2>本人站务案件有更新</h2>' +
      '<section class="o-message-body"><time>12-11 21:56</time></section>' +
      '<time hidden>12-01</time><header><time datetime="12-15 18:04"></time></header>' +
      '<a href="?view=staff&amp;category=system#latest">查看详情</a>' +
      '<a href="/account?view=cases&amp;case_id=73">查看详情</a></article>';
    expect(parseMessageInbox(html, 'notifications').items[0]).toMatchObject({
      time: '12-15 18:04', href: '/account?view=cases&case_id=73',
    });
  });

  it('主收件箱优先具体站务详情，标题或操作栏的相对地址基于通知页解析', () => {
    const item = (h: string, a: string) => parseMessageInbox(
      '<article class="o-message-item"><h2><a href="' + h + '">本人站务案件有更新</a></h2>' +
      '<div class="o-message-actions"><a href="' + a + '">查看详情 →</a></div></article>', 'notifications').items[0];
    const list = '/account?view=cases', detail = '?view=staff&id=14#update';
    expect(item(list, detail).href).toBe('/notice' + detail);
    expect(item(detail, list).href).toBe('/notice' + detail);
  });

  it('不把已读编号、正文和无效链接当作案件目标，不从正文推断站务通知', () => {
    const item = parseMessageInbox(`<article class="o-message-item" data-message-id="37">
      <h2>通知</h2><div class="o-message-body"><h2>本人站务案件有更新</h2><a href="/appeal?id=7">查看详情</a></div>
      <a disabled class="disabled" href="/account?view=cases">查看详情</a>
      <a download href="/appeal?id=8">查看详情</a><a href="https://example.test/notice">查看详情</a>
      <a href="/actions/community">查看详情</a></article>`, 'notifications').items[0];
    expect(item.caseUpdate).toBeUndefined();
    expect(item.href).toBe('/notice');
  });

  it('拒绝外站、危险协议、伪装域名、账号嵌入及操作端点作为消息目标', () => {
    const invalidUrls = [
      'https://example.com/msg?id=1', 'javascript:alert(1)', 'http://openorigin.link/msg?id=1',
      'https://openorigin.link.example.com/notice', 'https://user:password@openorigin.link/notice',
      '//example.com/notice', '/actions/community',
    ];
    for (const url of invalidUrls) {
      const notification = parseMessageInbox(`<article id="notice-unsafe" class="o-message-item"><h2><a href="${url}">通知</a></h2><span class="o-avatar"><img src="${url}"></span></article>`, 'notifications');
      expect(notification.items[0].href).toBe('/notice#notice-unsafe');
      if (url !== '/actions/community') expect(notification.items[0].avatar).toBeUndefined();
      const contacts = parseMessageInbox(`<a class="o-dm-contact" href="${url}"><strong>联系人</strong><p>消息预览</p></a>`, 'letters');
      expect(contacts.items).toEqual([]);
      expect(contacts.status).toBe('unsupported');
    }
  });

  it('只接收消息中心内的下一页，忽略外站和已禁用的分页链接', () => {
    for (const kind of ['notifications', 'staff'] as MessageKind[]) {
      const result = parseMessageInbox(`<section class="o-message-panel"><div class="o-message-empty"><h2>暂无消息</h2></div>
        <nav class="o-pagination"><a rel="next" href="https://example.com/notice">下一页</a></nav></section>`, kind);
      expect(result.nextUrl).toBeUndefined();
    }
    const disabled = parseMessageInbox(`<aside class="o-dm-contacts"><div class="o-dm-contacts-empty"><p>没有会话</p></div>
      <nav class="o-pagination"><span class="disabled"><a rel="next" href="/notice?view=letters&amp;url=2">下一页</a></span></nav></aside>`, 'letters');
    expect(disabled.nextUrl).toBeUndefined();
  });
});
