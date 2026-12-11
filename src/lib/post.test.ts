import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePost, readerPath, sanitizePostHtml } from './post';

// Minimal fixtures are independently authored from observed HTML selectors.
// They contain no copied forum article and do not represent authenticated samples.
const publicPost = (body: string, extra = '') => `<main>
  <nav class="o-breadcrumb"><a href="/">社区</a><a href="/?view=list&amp;section=13">新手指南</a></nav>
  <article class="o-op-card"><header class="o-post-header"><h1>一篇公开的技术笔记</h1>
    <div class="o-op-byline"><a class="o-op-byline-avatar" href="/user?identity=member42"><img src="/assets/avatar.png"></a>
      <div class="o-op-byline-name"><a href="/user?identity=member42">笔记作者</a><span class="o-level">Lv2</span></div>
      <div class="o-op-byline-meta"><time>2026-12-10 15:00</time><span> · </span><span>12 浏览</span></div>
    </div><span class="o-post-tags"><a href="/?view=list&amp;section=13&amp;tags%5B0%5D=1">入门</a></span>
  </header><div class="o-op-body"><div class="o-content">${body}</div></div></article>${extra}</main>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('应用内帖子阅读与内容边界', () => {
  it('保留公开正文、作者、时间和分类，不请求额外内容', () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const post = parsePost(publicPost('<h3>配置步骤</h3><p>这是服务器提供的公开正文。</p>'), '/msg?id=42');
    expect(post).toMatchObject({
      status: 'ready', id: '42', title: '一篇公开的技术笔记', author: '笔记作者',
      authorUrl: '/user?identity=member42', authorLevel: 'Lv2', published: '2026-12-10 15:00',
      views: '12 浏览', category: '新手指南', categoryUrl: '/?view=list&section=13',
      avatar: 'https://openorigin.link/assets/avatar.png',
    });
    expect(post.tags).toEqual([{ name: '入门', href: '/?view=list&section=13&tags%5B0%5D=1' }]);
    expect(post.html).toContain('这是服务器提供的公开正文。');
    expect(request).not.toHaveBeenCalled();
  });

  it('移除脚本、样式、事件处理、嵌入框架和危险资源，不执行原页行为', () => {
    const execute = vi.fn();
    const request = vi.fn();
    vi.stubGlobal('__readerProbe', execute);
    vi.stubGlobal('fetch', request);
    const html = sanitizePostHtml(`<script>window.__readerProbe()</script><style>body{display:none}</style>
      <iframe src="https://example.com/"></iframe><form action="/actions/community"><input name="action" value="react"></form>
      <p style="color:red" onclick="window.__readerProbe()">可见正文</p>
      <a href="javascript:alert(1)">脚本链接</a><img src="/actions/logout" onerror="window.__readerProbe()">
      <img src="data:image/svg+xml,unsafe"><img src="http://example.com/image.png">`, '/msg?id=42');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('script, style, iframe, form, input')).toBeNull();
    expect(doc.querySelector('[style], [onclick], [onerror]')).toBeNull();
    expect(doc.querySelector('a')?.hasAttribute('href')).toBe(false);
    expect(doc.querySelectorAll('img')).toHaveLength(0);
    expect(doc.body.textContent).toContain('可见正文');
    expect(execute).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('保留同站帖子链接，外站 HTTPS 链接隔离打开，拒绝账号嵌入及动作端点', () => {
    const html = sanitizePostHtml(`<a href="https://openorigin.link/msg?id=7#reply-2">帖子</a>
      <a href="https://example.com/docs">外部资料</a>
      <a href="https://user:password@openorigin.link/msg?id=7">账号链接</a>
      <a href="/actions/community">动作端点</a>`, '/msg?id=42');
    const links = new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a');
    expect(links[0].getAttribute('href')).toBe('/msg?id=7#reply-2');
    expect(links[0].hasAttribute('target')).toBe(false);
    expect(links[1].getAttribute('href')).toBe('https://example.com/docs');
    expect(links[1].getAttribute('target')).toBe('_blank');
    expect(links[1].getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[2].hasAttribute('href')).toBe(false);
    expect(links[3].hasAttribute('href')).toBe(false);
  });

  it('保留安全图片和视频 source，移除自动播放，并生成受控的代码复制按钮', () => {
    const html = sanitizePostHtml(`<img src="/assets/diagram.png" style="position:fixed">
      <video autoplay><source src="https://media.openorigin.link/demo.mp4" type="video/mp4"></video>
      <audio src="javascript:alert(1)"></audio>
      <div class="o-code-block"><div class="o-code-bar"><span>text</span><button onclick="alert(1)">原页按钮</button></div>
      <pre><code>print(&quot;hello&quot;)</code></pre></div>`, '/msg?id=42');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const image = doc.querySelector('img');
    expect(image?.getAttribute('src')).toBe('https://openorigin.link/assets/diagram.png');
    expect(image?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(image?.hasAttribute('style')).toBe(false);
    expect(doc.querySelector('video source')?.getAttribute('src')).toBe('https://media.openorigin.link/demo.mp4');
    expect(doc.querySelector('video')?.hasAttribute('controls')).toBe(true);
    expect(doc.querySelector('video')?.hasAttribute('autoplay')).toBe(false);
    expect(doc.querySelector('audio')).toBeNull();
    expect(doc.querySelector('pre code')?.textContent).toBe('print("hello")');
    expect(doc.querySelectorAll('button')).toHaveLength(1);
    expect(doc.querySelector('button')?.hasAttribute('data-reader-copy')).toBe(true);
    expect(html).not.toContain('原页按钮');
  });

  it('受限帖子只显示实际公开摘要和权限说明，不生成隐藏正文或附件', () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    const post = parsePost(`<article class="o-op-card"><header class="o-post-header"><h1>受限笔记</h1></header>
      <div class="o-op-body"><p class="o-post-summary">服务器公开的摘要。</p>
      <section class="o-locked-content" data-restricted-topic><h2>用户等级未达标，无法查看</h2>
      <p>此帖子需要 Lv1 及以上。</p><p>正文与附件仅对符合条件的成员开放。</p>
      <a href="/login?return=%2Fmsg%3Fid%3D192">登录账号</a></section></div></article>`, '/msg?id=192');
    expect(post).toMatchObject({ status: 'ready', summary: '服务器公开的摘要。', html: '', attachments: [], replies: [] });
    expect(post.gate).toEqual({
      title: '用户等级未达标，无法查看',
      detail: '此帖子需要 Lv1 及以上。\n正文与附件仅对符合条件的成员开放。', loginRequired: true,
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('提取已返回的回复和附件信息，保留原帖动作及附件权限说明', () => {
    const attachmentId = '0123456789abcdef0123456789abcdef';
    const extra = `<section class="o-attachment-list"><div class="o-attach-card"><b class="o-attach-name">notes.zip</b>
      <span class="o-attach-sub">ZIP · Lv1 · 2 KB</span><a class="o-attach-dl-btn" href="/attachment?id=${attachmentId}">查看附件</a></div></section>
      <section id="post-comments" class="o-discussion"><div class="panel-body"><article class="o-reply o-reply-stream" id="reply-8">
      <div class="o-reply-avatar-col"><img src="/assets/commenter.png"></div><div class="o-reply-body-col">
      <header class="o-reply-head"><a class="o-reply-author-name" href="/user?identity=member8">回复作者</a>
      <span class="o-reply-stamp"><time>刚刚</time><span class="o-floor">2 楼</span></span></header>
      <div class="o-content"><p>服务器返回的可见回复。</p></div></div></article></div></section>`;
    const post = parsePost(publicPost('<p>正文</p>', extra), '/msg?id=42');
    expect(post.attachments[0]).toMatchObject({ name: 'notes.zip', href: `/attachment?id=${attachmentId}`, detail: 'ZIP · Lv1 · 2 KB', requiredLevel: 'Lv1' });
    expect(post.repliesKnown).toBe(true);
    expect(post.replies[0]).toMatchObject({ id: 'reply-8', author: '回复作者', authorUrl: '/user?identity=member8', time: '刚刚', floor: '2 楼', href: '/msg?id=42#reply-8', nested: false });
    expect(post.replies[0].html).toContain('服务器返回的可见回复。');
  });

  it('未知布局和登录页使用明确状态，并拒绝外站、危险协议与非帖子地址', () => {
    expect(parsePost('<html><title>维护中</title><body>稍后恢复</body></html>', '/msg?id=42').status).toBe('unsupported');
    expect(parsePost('<body data-page="login"><form action="/actions/login"></form></body>', '/msg?id=42').status).toBe('guest');
    for (const path of ['https://example.com/msg?id=42', 'javascript:alert(1)', 'http://openorigin.link/msg?id=42', 'https://user:password@openorigin.link/msg?id=42', '/actions/community', '/msg?id=not-a-number']) {
      expect(() => readerPath(path)).toThrow();
    }
    expect(readerPath('https://openorigin.link/msg?id=42#post-comments')).toBe('/msg?id=42#post-comments');
  });

  it('留言后续页省略主楼正文仍可读取评论，并保留真实首楼入口', () => {
    const html = `<article class="o-op-card"><header class="o-post-header"><h1>分页测试</h1></header>
      <div class="o-op-page-banner">当前正在查看留言第 2 / 3 页（已隐藏楼主正文）<a href="?id=42">← 返回第 1 页查看楼主正文</a></div></article>
      <section class="o-discussion" id="post-comments"><article class="o-reply" id="reply-20"><div class="o-reply-body-col"><header class="o-reply-head"><span class="o-reply-author-name">成员</span></header><div class="o-content">第二页评论</div></div></article>
      <nav class="o-pagination"><a rel="next" href="?id=42&amp;reply_page=3#post-comments">下一页 ›</a></nav></section>`;
    for (const path of ['/msg?id=42&reply_page=2#post-comments', '/msg?id=42&reply_focus=20#reply-20']) {
      const post = parsePost(html, path);
      expect(post.status).toBe('ready');
      expect(post.html).toBe('');
      expect(post.bodyOmitted).toEqual({ notice: '当前正在查看留言第 2 / 3 页（已隐藏楼主正文）', href: '/msg?id=42' });
      expect(post.replies.map(reply => reply.id)).toEqual(['reply-20']);
      expect(post.nextRepliesUrl).toBe('/msg?id=42&reply_page=3#post-comments');
    }
    expect(parsePost(html, '/msg?id=42').status).toBe('unsupported');
    expect(parsePost(html.replace('?id=42', '?id=99'), '/msg?id=42&reply_page=2').status).toBe('unsupported');
    expect(parsePost(html.replace('o-op-page-banner', 'unrecognized-banner'), '/msg?id=42&reply_page=2').status).toBe('unsupported');
    expect(parsePost(html.replace('id="post-comments"', '').replace('class="o-discussion"', ''), '/msg?id=42&reply_page=2').status).toBe('unsupported');
  });
});
