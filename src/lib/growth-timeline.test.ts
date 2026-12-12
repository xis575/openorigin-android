import { describe, expect, it } from 'vitest';
import { walletFixture } from '../test-fixtures/wallet';
import { growthTimeline } from './growth-timeline';

const container = (body: string) => new DOMParser().parseFromString('<section>' + body + '</section>', 'text/html').querySelector('section')!;
const dated = '<p>12 月 1 日 · 完成每日签到</p><p>12月2日 18:02 · <a href="/msg?id=8">参与讨论</a> · 话题 B</p>';
const structured = '<article class="o-growth-entry"><span class="o-growth-delta">+3 XP</span><div><p>回复：<a href="/msg?id=7&amp;reply_page=2#reply-4">话题 A</a></p><time>昨天 09:32</time></div></article>';

describe('账户成长记录的保守解析', () => {
  it('从相邻完整记录分出标题、时间和增量，保留站内地址且不改变输入 DOM', () => {
    const node = container('<h2 id="growth">成长明细</h2>' + structured +
      '<div class="o-growth-entry"><b class="o-growth-delta">−1</b><a href="?view=growth#xp">经验调整</a><time>前天</time></div>');
    const original = node.innerHTML;
    expect(growthTimeline(node, '/account')).toEqual([
      { title: '回复：话题 A', time: '昨天 09:32', delta: '+3 XP', href: '/msg?id=7&reply_page=2#reply-4' },
      { title: '经验调整', time: '前天', delta: '−1', href: '/account?view=growth#xp' },
    ]);
    expect(node.innerHTML).toBe(original);
    expect(growthTimeline(container(structured), '/account?view=growth')).toHaveLength(1);
  });

  it('纯日期行需要成长记录语境，不补造经验值、标题或地址', () => {
    const node = container('<h2>成长记录</h2>' + dated);
    expect(growthTimeline(node, '/account')).toEqual([
      { title: '完成每日签到', time: '12 月 1 日' },
      { title: '参与讨论 · 话题 B', time: '12月2日 18:02', href: '/msg?id=8' },
    ]);
    expect(growthTimeline(container('<h2>邀请记录</h2>' + dated), '/account')).toBeUndefined();
    expect(growthTimeline(container('<h2>成长记录</h2><p>12月1日 · 签到</p>'), '/account')).toBeUndefined();
    expect(growthTimeline(container('<h2>成长记录</h2>' + dated + '<p>额外说明</p>'), '/account')).toBeUndefined();
  });

  it('相似结构的钱包及非账户页面仍交给原解析流程', () => {
    const history = new DOMParser().parseFromString(walletFixture(), 'text/html').querySelector('#ob-ledger-history')!;
    expect(growthTimeline(history, '/account')).toBeUndefined();
    for (const path of ['/account?view=wallet', '/notice', '/user?identity=sample', 'https://example.test/account']) {
      expect(growthTimeline(container(structured), path)).toBeUndefined();
    }
  });

  it('不折叠含表单、多个目标、不兼容链接、额外动作或缺字段的整组记录', () => {
    const invalid = [
      '<form><button>签到</button></form>',
      structured.replace('</p>', '<a href="/account">另一项</a></p>'),
      structured.replace('</p>', '<button>操作</button></p>'),
      structured.replace('</article>', '<small>请先核对</small></article>'),
      structured.replace('昨天 09:32', ''),
      structured.replace(' href=', ' download href='),
      ...['https://example.test/', '/actions/community', '/logout', 'javascript:void(0)'].map(path => structured.replace('/msg?id=7&amp;reply_page=2#reply-4', path)),
    ];
    for (const extra of invalid) expect(growthTimeline(container(structured + extra), '/account')).toBeUndefined();
  });
});
