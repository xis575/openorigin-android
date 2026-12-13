import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtraPageControls } from '../components/ExtraPageControls';
import { FeedTools } from '../components/DiscoverUpdates';
import { noticeSubmitLabel, parseExtraPageControl } from './extra-page-controls';
import { parsePosts } from './forum';

const url = (path: string) => new URL(path, 'https://openorigin.link');
function parse(markup: string, path: string) {
  const doc = new DOMParser().parseFromString('<main>' + markup + '</main>', 'text/html');
  return parseExtraPageControl(doc.querySelector('main')!.lastElementChild!, url(path));
}

describe('有操作的空状态', () => {
  it('保留申诉入口原文、站内返回目标和纯文本邀请提示', () => {
    expect(parse('<div class="o-account-empty"><span class="o-account-empty-icon"><i>✓</i></span>' +
      '<h3>没有案件</h3><p>当前没有记录</p><a class="btn" href="/">返回论坛</a></div>', '/account?view=cases'))
      .toMatchObject({ icon: 'account', title: '没有案件', text: '当前没有记录', links: [{ href: '/', label: '返回论坛' }] });
    expect(parse('<p class="o-invite-empty">暂无可用邀请</p>', '/account?view=invites'))
      .toMatchObject({ icon: 'invites', text: '暂无可用邀请', links: [] });
  });
  it('筛选无结果只用当前分类下真实存在的“全部”链接', () => {
    const empty = '<div class="o-message-empty"><i aria-hidden="true"></i><h2>没有未读</h2><p>已查看所有内容</p></div>';
    const anchors = '<a href="/notice">全部</a><a href="?kind=reply">全部</a>';
    expect(parse(anchors + empty, '/notice?read=no&kind=reply&url=2')?.links).toEqual([{ href: '/notice?kind=reply', label: '全部' }]);
    expect(parse(anchors + empty, '/notice?read=no&kind=system')?.links).toEqual([]);
    expect(parse(empty, '/account')).toBeUndefined();
  });
  it('未识别控件、外部链接、下载和提交保留给通用解析器，不能被卡片截断', () => {
    for (const child of ['<button>发送</button>', '<form></form>', '<a href="https://example.org">链接</a>',
      '<a href="/actions/community">提交</a>', '<a href="/" download>附件</a>', '<a aria-disabled="true" href="/">禁用</a>',
      '<textarea></textarea>', '<span id="anchor">定位点</span>', '<details>说明</details>']) {
      expect(parse('<div class="o-account-empty"><h3>提示</h3>' + child + '</div>', '/account')).toBeUndefined();
    }
  });
  it('未读消息图标按站点动作和消息范围补齐按钮名称', () => {
    const label = (action: string, fields: string, path = '/notice') => {
      const doc = new DOMParser().parseFromString('<div class="o-message-tools"><form><input name="action" value="' +
        action + '">' + fields + '<button type="submit"><i></i></button></form></div>', 'text/html');
      return noticeSubmitLabel(doc.querySelector('form')!, path);
    };
    expect(label('message_read', '')).toBe('将全部通知标为已读');
    expect(label('staff_message_read', '')).toBe('将站务通知标为已读');
    expect(label('message_read', '<input name="kind" value="letter">')).toBe('将私信标为已读');
    expect(label('staff_message_read', '<input name="id" value="12">')).toBe('标为已读');
    expect(label('message_read', '', '/account')).toBeUndefined();
    expect(label('unknown_action', '')).toBeUndefined();
  });
});

const board = '<main><header class="o-sec-hero"><div class="o-board-intro-mods">' +
  '<a class="o-board-mod-pill" href="/user?identity=mod">版主昵称</a>' +
  '<a class="o-board-mod-pill" href="https://example.org/user?identity=other">站外目标</a></div></header>' +
  '<details data-sec-notice="12" data-sec-notice-hash="abc" open><summary><strong>本版公告 / 版规</strong></summary>' +
  '<div data-sec-notice-body><p>第一行<br>第二行</p><ol start="2"><li>请先阅读</li></ol>' +
  '<a href="/msg?id=37">示例</a><script>不要渲染</script></div></details>' +
  '<section class="o-topic-panel"><div class="o-forum-empty"></div></section></main>';
const path = '/?view=list&section=12';
describe('板块信息和可点击入口', () => {
  let host: HTMLElement, root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); localStorage.clear();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it('解析真实链接和换行，跳过搜索页、跨版规则与外站版主', () => {
    const info = parsePosts(board, path).boardInfo!;
    expect(info.moderators).toEqual([{ href: '/user?identity=mod', label: '版主昵称' }]);
    expect(info.notice?.body).toContain('第一行\n第二行\n2. 请先阅读');
    expect(info.notice?.body).not.toContain('不要渲染');
    expect(parsePosts(board, '/search?section=12').boardInfo).toBeUndefined();
    expect(parsePosts(board, '/?view=list&section=13').boardInfo?.notice).toBeUndefined();
    expect(parsePosts(board, '/?view=list').boardInfo).toBeUndefined();
  });
  it('无分页仍呈现版主和公告，完整公告可展开，按板块和版本保存收起状态', async () => {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(300);
    const open = vi.fn();
    const render = async (source: string) => act(async () => root.render(createElement(FeedTools, { controls: parsePosts(source, path), open })));
    const click = async (name: string) => act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === name)!.click());
    await render(board); await click('版主昵称'); expect(open).toHaveBeenCalledWith('/user?identity=mod');
    await click('展开完整公告'); expect(host.querySelector('.is-clamped')).toBeNull();
    await click('示例'); expect(open).toHaveBeenCalledWith('/msg?id=37');
    await click('本版公告 / 版规'); expect(localStorage.getItem('o_sec_notice_closed_12_abc')).toBe('1');
    await act(async () => root.render(null)); await render(board);
    expect(host.querySelector('.oo-board-notice > button')?.getAttribute('aria-expanded')).toBe('false');
    await render(board.replace('abc', 'abc2'));
    expect(host.querySelector('.oo-board-notice > button')?.getAttribute('aria-expanded')).toBe('true');
  });
  it('空状态按钮仅跳原地址，无链接时不造按钮', async () => {
    const open = vi.fn();
    const control = parse('<div class="o-account-empty"><h3>记录为空</h3><a href="/">返回首页</a></div>', '/account')!;
    await act(async () => root.render(createElement(ExtraPageControls, { control, open })));
    await act(async () => host.querySelector('button')!.click()); expect(open).toHaveBeenCalledWith('/');
    await act(async () => root.render(createElement(ExtraPageControls, { control: { ...control, links: [] }, open })));
    expect(host.querySelector('button')).toBeNull();
  });
});
