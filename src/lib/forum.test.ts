import { describe, expect, it } from 'vitest';
import { knownSections, parseHome, parsePosts, postsPath } from './forum';
import { forumUrl } from './native';

describe('真实页面契约与链接边界', () => {
  it('区分24小时热门与累计热度，并保留全部排序值', () => {
    for (const order of ['replies', 'day', 'hot', 'heat', 'featured'] as const) {
      expect(new URL(postsPath({ order }), 'https://openorigin.link').searchParams.get('order')).toBe(order);
    }
    expect(postsPath()).toBe('/?view=list');
  });

  it('支持无关键词的条件搜索，并保留作者/等级/附件/评论范围与板区', () => {
    const url = new URL(postsPath({ section: 11, filters: { author: '测试作者', level: 'public', attach: '1', scope: 'all' }, page: 2 }), 'https://openorigin.link');
    expect(url.pathname).toBe('/search');
    expect(Object.fromEntries(url.searchParams)).toEqual({ sosuo: '', section: '11', author: '测试作者', level: 'public', attach: '1', scope: 'all', url: '2' });
    expect(() => postsPath({ nextUrl: '/account' })).toThrow('地址无效');
    expect(() => postsPath({ nextUrl: 'https://example.com/' })).toThrow();
  });
  it('保留全部 13 个真实板区 ID，并从服务器读取计数', () => {
    const sections = knownSections.map(s => `<a class="o-board-card" href="/?view=list&section=${s.id}" title="板区介绍"><b class="o-board-name">${s.name}</b><span class="o-board-count">1,234 篇帖子</span></a>`).join('');
    const home = parseHome(`<main>${sections}<div class="o-home-notice-text">社区公告</div></main>`);
    expect(home.sections.map(s => s.id)).toEqual([1, 11, 3, 7, 8, 10, 2, 4, 12, 13, 5, 6, 9]);
    expect(home.sections.every(s => s.postCount === 1234)).toBe(true);
    expect(home.user).toBeNull();
    expect(home.announcements).toEqual(['社区公告']);
  });

  it('从真实卡片元数据读取帖子数和完整更新时间，不把相对时间当计数', () => {
    const description = '服务器返回的完整介绍：支持 2027 版本、工具链与实践；此段介绍保持完整，不截断。';
    const home = parseHome(`<main><a class="o-board-card" href="/?view=list&amp;section=11" title="${description}"><span class="o-board-name">本地模型</span><div class="o-board-mid"><strong>9,876</strong> 篇帖子</div><div class="o-board-foot"><div class="o-board-stats"><span class="o-board-updated">最近更新于 <time>37分钟前</time></span></div></div></a><a class="o-board-card" href="/?view=list&amp;section=9"><span class="o-board-name">追杀令</span><div class="o-board-stats"><span class="o-board-updated">更新于 8天前</span></div></a></main>`);
    expect(home.sections[0]).toEqual({ id: 11, name: '本地模型', description, postCount: 9876, lastUpdated: '最近更新于 37分钟前' });
    expect(home.sections[1]).toMatchObject({ id: 9, name: '追杀令', lastUpdated: '更新于 8天前' });
    expect(home.sections[1].postCount).toBeUndefined();
  });

  it('保留实时标题、名称和13板块数据，兼容零帖子及缺失更新时间', () => {
    const cards = knownSections.map((section, index) => `<a class="o-board-card" href="/?view=list&amp;section=${section.id}" title="完整介绍 ${index}"><span class="o-board-name">${section.name}</span><div class="o-board-mid"><span>${index}</span> 篇帖子</div>${index ? `<div class="o-board-stats"><span class="o-board-updated">最近更新于 ${index + 3}分钟前</span></div>` : ''}</a>`).join('');
    const home = parseHome(`<main>${cards}</main>`);
    expect(home.sections.map((section) => [section.id, section.name])).toEqual(knownSections.map((section) => [section.id, section.name]));
    expect(home.sections.map((section) => section.postCount)).toEqual(knownSections.map((_, index) => index));
    expect(home.sections[0]).toMatchObject({ postCount: 0, description: '完整介绍 0' });
    expect(home.sections[0].lastUpdated).toBeUndefined();
    expect(home.sections[12].lastUpdated).toBe('最近更新于 15分钟前');
  });

  it('带类数字与带单位元数据均可读取，缺失或无效计数不补零', () => {
    const card = (id: number, content: string) => `<a class="o-board-card" href="/?section=${id}"><span class="o-board-name">来自服务器的板块${id}</span>${content}</a>`;
    const home = parseHome(`<main>${card(1, '<span class="o-board-count">41</span>')}${card(2, '<div class="o-board-stats">共 2，345 篇帖子 · 最近更新于 9分钟前</div>')}${card(3, '<div class="o-board-mid">1,23 篇帖子</div>')}${card(4, '<div class="o-board-foot">最近更新于 2027-01-02，在线 25 人</div>')}${card(5, '<div class="o-board-mid">1.5 篇帖子</div>')}</main>`);
    expect(home.sections.map((section) => section.postCount)).toEqual([41, 2345, undefined, undefined, undefined]);
    expect(home.sections[0].name).toBe('来自服务器的板块1');
  });

  it('提取帖子并保留分页 url 参数以及当前分类', () => {
    const page = parsePosts(`<main class="o-list-page"><section class="o-topic-panel">
      <article class="o-topic-row" data-topic-id="42"><h2><a data-topic-link href="/msg?id=42" title="完整摘要"><span class="o-event-badge">活动</span>模型部署记录</a></h2>
      <span class="o-topic-byline-name">开发者</span><img class="o-avatar-image" src="/assets/avatar.png">
      <div class="o-topic-meta"><time>2 分钟前</time></div><span class="o-post-tags"><a class="o-tag">部署</a></span>
      <span class="o-metric-item" title="浏览量"><strong>17</strong></span><span class="o-metric-item" title="回复数"><strong>3</strong></span>
      </article></section><nav class="o-pagination"><a rel="next" href="?view=list&section=11&url=2">下一页</a></nav></main>`, '/?view=list&section=11');
    expect(page.posts[0]).toMatchObject({ id: '42', title: '模型部署记录', href: '/msg?id=42', author: '开发者', views: '17', replies: '3', tags: ['部署'] });
    expect(page.nextUrl).toBe('/?view=list&section=11&url=2');
    expect(page.hasNext).toBe(true);
  });

  it('正确处理无结果与末页，拒绝把维护页当成空列表', () => {
    expect(parsePosts('<main class="o-search-page"><section class="o-topic-panel"><p class="o-forum-empty">暂无结果</p></section></main>')).toEqual({ posts: [], hasNext: false, nextUrl: undefined });
    expect(() => parsePosts('<main>maintenance</main>')).toThrow();
    expect(() => parseHome('<title>Just a moment...</title>')).toThrow('访问验证');
  });

  it('不打开外站、危险协议或伪装域名，不载入外站头像', () => {
    for (const link of ['javascript:alert(1)', 'http://openorigin.link/', 'https://openorigin.link.example.com/', 'https://user:pass@openorigin.link/']) expect(() => forumUrl(link)).toThrow();
    const result = parsePosts(`<main class="o-list-page"><section class="o-topic-panel"><article class="o-topic-row" data-topic-id="8"><h2><a data-topic-link href="/msg?id=8">帖子</a></h2><img class="o-avatar-image" src="https://example.com/track"></article></section><nav class="o-pagination"><a rel="next" href="https://example.com/">下一页</a></nav></main>`);
    expect(result.posts[0].avatar).toBeUndefined();
    expect(result.hasNext).toBe(false);
    expect(forumUrl('/msg?id=8')).toBe('https://openorigin.link/msg?id=8');
  });

  it('保留等级限制，并通过分类标签恢复真实板区', () => {
    const result = parsePosts(`<section class="o-topic-panel"><article class="o-topic-row o-topic-restricted" data-topic-id="9" data-restricted-topic><h2><a data-topic-link href="/msg?id=9">受限帖子</a></h2><span class="o-restricted-requirement">Lv1 及以上</span><div class="o-post-tags"><a class="o-tag" href="/?view=list&section=11&tags%5B0%5D=135">本地推理</a></div></article></section>`);
    expect(result.posts[0]).toMatchObject({ locked: 'Lv1 及以上', section: '本地模型' });
  });
});

describe('信息流统计语义', () => {
  const parseRow = (metrics: string) => parsePosts(
    '<section class="o-topic-panel"><article class="o-topic-row" data-topic-id="42"><h2><a href="/msg?id=42">帖子</a></h2>' +
    metrics + '</article></section>',
  ).posts[0];

  it('按名称读取重排后的统计，缺失点赞时不把别的数字当成点赞', () => {
    const post = parseRow('<span class="o-metric-item" title="获投 6 O币"><strong>6</strong></span>' +
      '<span class="o-metric-item" aria-label="回复数"><strong>0</strong></span>' +
      '<span class="o-metric-item" title="浏览量">1,024</span>');
    expect(post.receivedCoins).toBe('6');
    expect(post.views).toBe('1,024');
    expect(post.replies).toBe('0');
    expect(post.likes).toBeUndefined();
  });

  it('缺数字和多义数字不被补为统计；无标记的旧三列布局仍可解析', () => {
    const invalid = parseRow('<span class="o-metric-item" title="点赞量"><strong>1</strong><strong>2</strong></span>');
    expect(invalid.likes).toBeUndefined();
    expect(invalid.views).toBeUndefined();
    expect(parseRow(['99', '5', '0'].map(n => '<span class="o-metric-item"><strong>' + n + '</strong></span>').join('')))
      .toMatchObject({ views: '99', likes: '5', replies: '0' });
  });
});

describe('信息流摘要清理', () => {
  const summary = (preview: string, title = '相册分享') => parsePosts(
    `<section class="o-topic-list"><article class="o-topic-row" data-topic-id="9">
      <h2><a data-topic-link href="/msg?id=9" title="${preview}">${title}</a></h2>
    </article></section>`,
  ).posts[0].summary;

  it('跳过完全重复的标题，首行重复时只保留后文', () => {
    expect(summary('  版本   记录  ', '版本 记录')).toBeUndefined();
    expect(summary('相册分享\n\n周末拍的照片')).toBe('周末拍的照片');
    expect(summary('相册分享 功能介绍')).toBe('相册分享 功能介绍');
  });

  it('重复标题和对齐占位加截断的编辑器图片标记不当作摘要', () => {
    expect(summary('② {center} {center} {center} ![图片](oo-im', '②')).toBeUndefined();
    expect(summary('{center}')).toBeUndefined();
    expect(summary('相册分享\n{left} {right}\n![图片](oo-image:a4…')).toBeUndefined();
  });

  it('清理已发布图片的扩展名和截断标记，文件引用只保留显示名', () => {
    const id = '0123456789abcdef01234567';
    for (const extension of ['jpg', 'jpeg', 'png', 'webp', 'thumb.v2.JPG']) {
      expect(summary('相册分享\n![图片](oo-image:' + id + '.' + extension + '){right}')).toBeUndefined();
    }
    expect(summary('封面 ![花](oo-image:' + id + '.jpg){left} 拍于清晨')).toBe('封面 拍于清晨');
    expect(summary('说明 ![图片](oo-image:' + id + '.jp…')).toBe('说明');
    expect(summary('[说明](oo-file:demo.txt) [步骤](oo-file:v2.a.md) [下载](oo-file:pack_1-2.zip)')).toBe('说明 步骤 下载');
    expect(summary('下载 [附件](oo-file:pack.zi...')).toBe('下载 附件');
  });

  it('不清理错误键、示例代码或普通链接', () => {
    for (const key of ['.jpg', 'img..jpg', 'f.', '../demo', 'a/b', 'img.jpg?x', 'x'.repeat(161)]) {
      const preview = '![图片](oo-image:' + key + ') [说明](oo-file:' + key + ')';
      expect(summary(preview)).toBe(preview);
    }
    for (const preview of ['[说明](notes.md)', '\\[示例](oo-file:demo.txt)', '`[示例](oo-file:demo.zip)`', '![封面](https://example.test/demo.jpg)']) {
      expect(summary(preview)).toBe(preview);
    }
  });

  it('保留有效文字、普通 Markdown、变量与代码示例', () => {
    expect(summary('封面 ![图片](oo-image:img_42){center} 拍于清晨')).toBe('封面 拍于清晨');
    for (const preview of ['变量 {center} 的取值', '![图片](diagram.png)', '参数 `![图片](oo-image:test){right}`', 'foo {center: true}']) {
      expect(summary(preview)).toBe(preview);
    }
  });
});
