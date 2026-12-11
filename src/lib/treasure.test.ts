import { describe, expect, it, vi } from 'vitest';
import { forumRoutes, parseHome } from './forum';

const home = (widget = '') => `${widget}<main><a class="o-board-card" href="/?view=list&amp;section=11"><span class="o-board-name">本地模型</span></a></main>`;
const row = (index: number, options: { href?: string; detail?: string; rank?: string; name?: string } = {}) => `<li><span class="o-treasure-no">${options.rank ?? index}</span><a class="o-treasure-item" href="${options.href ?? `/msg?id=${100 + index}`}"><span class="o-treasure-file"><span class="o-treasure-ext">${index === 2 ? 'TXT' : 'ZIP'}</span><span class="o-treasure-name">${options.name ?? `sample-${index}.zip`}</span></span><span class="o-treasure-sub"><span class="o-treasure-topic">合成帖子 ${index}</span><span class="o-treasure-dl">${options.detail ?? `${1000 + index} 次 · <i class="fa fa-lock"></i>Lv1`}</span></span></a></li>`;
const widget = (rows: string) => `<div data-treasure><button data-treasure-trigger>秘籍</button><div class="o-treasure-pop"><div class="o-treasure-head"><strong>看看我们发现了什么</strong><span>近 7 天附件下载排行</span></div><ol class="o-treasure-list">${rows}</ol></div></div>`;

describe('首页秘籍 SSR 排行契约', () => {
  it('读取八条原始排名、文件名、格式、次数、等级和帖子地址，不额外请求接口', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    try {
      const result = parseHome(home(widget(Array.from({ length: 8 }, (_, i) => row(i + 1)).join(''))));
      expect(result.treasure).toMatchObject({ title: '看看我们发现了什么', periodLabel: '近 7 天附件下载排行' });
      expect(result.treasure?.items).toHaveLength(8);
      expect(result.treasure?.items[0]).toEqual({ rank: 1, name: 'sample-1.zip', extension: 'ZIP', topicTitle: '合成帖子 1', topicPath: '/msg?id=101', downloads: 1001, downloadLabel: '1001 次', accessNotice: 'Lv1' });
      expect(result.treasure?.items[1].extension).toBe('TXT');
      expect(fetch).not.toHaveBeenCalled();
    } finally { fetch.mockRestore(); }
  });

  it('缺少排行榜或列表时保持未提供状态，真正空列表不补示例条目', () => {
    expect(parseHome(home()).treasure).toBeUndefined();
    expect(parseHome(home('<div data-treasure><button>秘籍</button></div>')).treasure).toBeUndefined();
    expect(parseHome(home(widget(''))).treasure?.items).toEqual([]);
    expect(forumRoutes.treasure).toBe('/__openorigin_app__/treasure');
  });

  it('保留完整文件名、原帖参数和权限原文，合法零次数不是缺失', () => {
    const rows = row(1, { detail: '1,234 次 · Lv2 · 解锁说明请查看原帖', href: '/msg?id=41&amp;reply_focus=9#reply-9', name: '完整的长文件名-用于真实内容显示.txt' }) + row(2, { detail: '0 次' });
    const items = parseHome(home(widget(rows))).treasure!.items;
    expect(items[0]).toMatchObject({ name: '完整的长文件名-用于真实内容显示.txt', downloads: 1234, downloadLabel: '1,234 次', accessNotice: 'Lv2 · 解锁说明请查看原帖', topicPath: '/msg?id=41&reply_focus=9#reply-9' });
    expect(items[1]).toMatchObject({ downloads: 0, downloadLabel: '0 次' });
    expect(items[1].accessNotice).toBeUndefined();
  });

  it('不把未知下载说明、非法数字或溢出数字编造成零，也不猜缺失排名', () => {
    const rows = row(1, { detail: '次数暂未公布 · 登录后查看', rank: '' }) + row(2, { detail: '12,34 次 · Lv1' }) + row(3, { detail: '9007199254740993 次' });
    const items = parseHome(home(widget(rows))).treasure!.items;
    expect(items[0]).toMatchObject({ accessNotice: '次数暂未公布 · 登录后查看' });
    expect(items[0].rank).toBeUndefined();
    for (const item of items) { expect(item.downloads).toBeUndefined(); expect(item.downloadLabel).toBeUndefined(); }
  });

  it('仅采用当前论坛的有效帖子链接，不猜下载链接或执行动作地址', () => {
    const invalid = ['https://example.com/msg?id=1', 'http://openorigin.link/msg?id=1', '/actions/community', '/attachment?id=1', '/msg?id=0', '/msg?id=bad'];
    const rows = invalid.map((href, i) => row(i + 1, { href })).join('');
    expect(parseHome(home(widget(rows))).treasure).toBeUndefined();
    expect(parseHome(home(widget(rows + row(8)))).treasure?.items.map(item => item.topicPath)).toEqual(['/msg?id=108']);
  });
});
