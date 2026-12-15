import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import ForumPage from '../components/ForumPage';
import { appPagePath, loadAppPage, loadAppPageCalendar, loadAppPageDiscussion, parseAppPage, refreshAppPageCaptcha, submitAppPageForm, type AppPageData, type AppPageNode } from './app-page';

vi.mock('konsta/react', async () => {
  const React = await import('react');
  return { Button: ({ children, rounded: _rounded, tonal: _tonal, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean }) => React.createElement('button', { type: 'button', ...props }, children) };
});
// Independent fixtures exercise public DOM/JS contracts. No authenticated production
// HTML, cookie, CSRF or account mutation is obtained by these tests.
const csrf = 'test-only-page-csrf-123456789';
const wrap = (body: string) => `<html><head><meta name="csrf-token" content="${csrf}"></head><body><main id="mian">${body}</main></body></html>`;
const settings = wrap(`<h1>个人设置</h1><form method="post" action="/actions/settings" data-settings-form aria-label="保存昵称"><input type="hidden" name="_csrf" value="test-only-form-csrf"><input type="hidden" name="operation_id" value="test-only-operation"><input type="hidden" name="version" value="9"><label for="nickname">昵称</label><input id="nickname" name="nickname" required maxlength="20" value="原昵称"><button type="submit">保存昵称</button><output class="o-settings-result"></output></form>`);
const community = (disabled = false) => wrap(`<h1>头像框</h1><article class="w-card"><h2>初窥门径</h2><p>免费领取</p><form data-v2-form method="post" action="/actions/community"><input type="hidden" name="action" value="claim_rendered_item"><input type="hidden" name="item_id" value="real-dom-item"><input type="hidden" name="operation_id" value="test-only-operation"><button type="submit" ${disabled ? 'disabled title="等级不足"' : ''}>领取头像框</button></form></article>`);
const feedback = (member = true) => wrap(`<section data-feedback-box data-feedback-logged-in="${member ? 1 : 0}"><h2>社区意见箱</h2>${member ? '<form data-feedback-form><textarea name="content" required minlength="2" maxlength="500"></textarea><button type="submit">提交建议</button></form>' : '<p><a href="/login">登录后参与</a></p>'}<ol data-feedback-list><li data-feedback-item="7"><p>建议内容</p>${member ? '<button type="button" data-feedback-vote="7" aria-pressed="false">2</button>' : '<a href="/login">登录后支持</a>'}<button type="button" data-feedback-thread-toggle="7">讨论 1</button><div data-feedback-thread="7" hidden></div>${member ? '<button type="button" data-feedback-delete="7">删除</button>' : ''}</li></ol></section>`);
const checkin = wrap(`<p>无关首页内容</p><details data-checkin-widget><summary>每日签到</summary><p data-checkin-summary>每天一点进步</p><form data-v2-form method="post"><input name="action" type="hidden" value="daily_checkin"><input name="operation_id" type="hidden" value="test-only-checkin-operation"><input name="not_sent_by_public_call" type="hidden" value="omit"><button type="submit">签到</button></form><div data-checkin-calendar data-calendar-lazy="2026-12"></div></details><section class="o-growth-section"><h2>成长记录</h2><strong data-growth-total>123</strong></section>`);
const fetchMock = vi.fn<typeof fetch>();
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
let root: Root | null = null, host: HTMLDivElement | null = null;
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); fetchMock.mockRejectedValue(new Error('Every HTTP response must be explicitly mocked')); });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = null; host?.remove(); host = null; vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const flatten = (nodes: AppPageNode[]): AppPageNode[] => nodes.flatMap((node) => [node, ...(node.kind === 'group' || node.kind === 'list' || node.kind === 'details' ? flatten(node.children) : node.kind === 'tabs' ? node.tabs.flatMap((tab) => flatten(tab.children)) : [])]);
const send = (page: AppPageData, values = {}, confirmed = false) => submitAppPageForm(page, page.forms[0].key, values, page.forms[0].buttons[0].key, { confirmed });
const posted = () => fetchMock.mock.calls.filter(([, request]) => request?.method === 'POST');
const postedBody = (index = 0) => posted()[index][1]!.body as FormData;

describe('个人设置（合成页面）', () => {
  const path = '/account?view=settings';
  const heading = '<div class="o-breadcrumb"><a href="/">O站</a><span aria-hidden="true">/</span><span>个人设置</span></div>';
  const identity = `<section class="o-settings-identity">
    <form class="o-settings-avatar-form" data-settings-form method="post" action="/actions/settings">
      <input type="hidden" name="_csrf" value="test-only-form-csrf">
      <input type="file" name="img" accept="image/*" required data-avatar-auto-submit>
      <button type="submit">上传头像</button>
    </form>
    <div class="o-settings-person-name"><h2>合成会员</h2><div class="o-settings-badges"><span>Lv2</span></div><a href="/wardrobe">我的装扮</a></div>
    <div class="o-settings-login-id"><span class="o-settings-label">UID</span><strong>856123</strong>
      <div class="o-settings-uid-actions"><button type="button">复制</button><output></output></div>
      <p>用来登录。<a href="/about">使用说明</a></p>
    </div></section>`;

  it('标题与面包屑合并，返回走本地回退；UID、等级及昵称合并，保留头像字段和独立链接', async () => {
    const page = parseAppPage(wrap(heading + `<div class="o-settings-heading"><h1>个人设置</h1>
      <a href="/">← 返回</a><a href="/user?identity=member">个人主页</a></div>` + identity), path);
    const nodes = flatten(page.nodes);
    expect(page.title).toBe('个人设置');
    expect(JSON.stringify(nodes)).not.toMatch(/个人设置|O站|未识别/);
    expect(nodes.filter(n => n.kind === 'back')).toMatchObject([{ label: '返回' }]);
    expect(nodes.filter(n => n.kind === 'link').map(n => n.href)).toEqual(['/user?identity=member', '/wardrobe']);
    expect(nodes.some(n => n.kind === 'text' && n.runs.some(run => run.href === '/about'))).toBe(true);
    expect(nodes.filter(n => n.kind === 'member-id')).toMatchObject([{ uid: '856123', name: '合成会员', level: 'Lv2' }]);
    expect(nodes.filter(n => n.kind === 'heading' || n.kind === 'text').flatMap(n => 'runs' in n ? n.runs.map(r => r.text) : [])).toEqual(['用来登录。', '使用说明']);
    expect(page.forms).toHaveLength(1);
    expect(page.forms[0].fields).toMatchObject([{ name: 'img', label: '头像图片', accept: 'image/*', required: true }]);
    await expect(send(page)).rejects.toThrow('请选择头像图片');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('只认设置头部的明确返回，不把有独立目标的链接、正文或其他账户页当返回', () => {
    for (const control of ['<a href="#">返回</a>', '<a href="javascript:history.back()">← 返回</a>', '<button type="button" onclick="window.history.back(); return false;">返回</button>']) {
      const page = parseAppPage(wrap('<header><h1>个人设置</h1>' + control + '</header>'), path);
      expect(flatten(page.nodes).map(n => n.kind)).toEqual(['back']);
    }
    const links = '<a href="/account?view=wallet">← 返回</a><a href="/">返回首页</a><a href="/#home-feedback">返回</a>';
    const page = parseAppPage(wrap('<header><h1>个人设置</h1>' + links + '</header><article><a href="/">← 返回</a></article>'), path);
    expect(flatten(page.nodes).filter(n => n.kind === 'link').map(n => n.href)).toEqual(['/account?view=wallet', '/', '/#home-feedback', '/']);
    const wallet = parseAppPage(wrap('<header><h1>钱包</h1><a href="/">← 返回</a></header>'), '/account?view=wallet');
    expect(flatten(wallet.nodes).some(n => n.kind === 'back')).toBe(false);
  });

  it('内联返回与内联 UID 不重复成正文，头像默认提交文案明确，不改独立说明', () => {
    const page = parseAppPage(wrap(`<header><h1>个人设置</h1><p><a href="/" onclick="history.back();return false">← 返回</a><a href="/user?identity=member">个人主页</a></p></header>
      <form class="o-settings-avatar-form" method="post" data-settings-form action="/actions/settings"><input type="file" name="img" data-avatar-auto-submit></form>
      <div><strong>合成会员</strong><span>Lv2</span>
      <p><span>UID</span><b>0021</b><button type="button">复制 UID</button><a href="/about">说明</a></p></div>`), path);
    const nodes = flatten(page.nodes);
    expect(nodes.map(node => node.kind)).toEqual(['back', 'link', 'form', 'member-id', 'link']);
    expect(nodes[3]).toMatchObject({ name: '合成会员', level: 'Lv2', uid: '0021' });
    expect(page.forms[0]).toMatchObject({ title: '上传头像', buttons: [{ label: '上传头像' }] });
  });

  it('缺失、歧义或禁用的 UID 不启用复制；保留原表单标签和其他面包屑链接', () => {
    for (const changed of [identity.replace('856123', '未知'), identity.replace('856123</strong>', '856123</strong><strong>22</strong>'), identity.replace('type="button"', 'disabled type="button"'), identity.replace('type="button"', 'data-copy-uid="111222" type="button"')]) {
      const page = parseAppPage(wrap(heading.replace('</div>', '<a href="/about">说明</a></div>') + '<h1>个人设置</h1>' +
        changed.replace('name="img"', 'name="img" aria-label="照片原图"')), path);
      const nodes = flatten(page.nodes);
      expect(nodes.some(n => n.kind === 'member-id')).toBe(false);
      expect(nodes.some(n => n.kind === 'link' && n.href === '/about')).toBe(true);
      expect(page.forms[0].fields[0].label).toBe('照片原图');
    }
  });
});

describe('账户和消息入口（离线页面）', () => {
  it('账户菜单与站点、返回主页、正文分开；只消除标题栏已显示的重复标题', () => {
    const page = parseAppPage(wrap(`<a href="/">O站</a><span>个人中心</span>
      <header><p>GROWTH &amp; O-COIN WALLET</p><h1>成长与账户</h1><p>查看成长经验。</p></header>
      <a href="/user?identity=member">返回个人主页</a>
      <nav class="o-account-nav"><a href="/account">我的成长</a>
        <a href="?view=wallet">O币 钱包</a><a href="?view=invites" aria-current="page">我的邀请</a>
        <a href="/appeal">处置与申诉</a><a href="?view=settings" aria-disabled="true">通知偏好</a></nav>
      <section><h2>我的成长 Lv2</h2></section>`), '/account');
    const nodes = flatten(page.nodes);
    const nav = nodes.find(node => node.kind === 'navigation');
    expect(nav?.kind === 'navigation' && nav.variant).toBe('account');
    expect(nav?.kind === 'navigation' && nav.items.map(item => item.href)).toEqual(['/account', '/account?view=wallet', '/account?view=invites', '/appeal', '/account?view=settings']);
    expect(nav?.kind === 'navigation' && nav.items.filter(item => item.current).map(item => item.label)).toEqual(['我的邀请']);
    expect(nav?.kind === 'navigation' && nav.items.at(-1)?.disabled).toBe(true);
    expect(nodes.filter(node => node.kind === 'link').map(node => node.label)).toEqual(['O站', '返回个人主页']);
    expect(page.title).toBe('成长与账户');
    expect(JSON.stringify(page.nodes)).not.toMatch(/成长与账户|GROWTH/);
    expect(JSON.stringify(page.nodes)).toContain('我的成长 Lv2');
    expect(JSON.stringify(page.nodes)).toContain('查看成长经验。');
  });

  it('拆分紧贴文本及嵌套数字，保留零与未显示计数的区别；筛选与表单各自可达', () => {
    const page = parseAppPage(wrap(`<h1>消息中心</h1>
      <a href="/notice">全部通知21</a><a href="?kind=reply"><span>回复与提及</span><b>6</b></a>
      <a href="?kind=like">收到的喜欢 <span>0</span></a><a href="?kind=follow">作者动态4</a>
      <a href="?kind=system">系统通知<span hidden>15</span></a><a href="?view=staff">站务通知3</a>
      <a href="?view=letters">私信</a><a href="/account?view=settings">通知偏好</a>
      <section><div><a href="?kind=reply">全部</a><a href="?read=no&amp;kind=reply">只看未读</a></div>
      <form action="/notice" method="get"><button>查找通知</button></form></section>`), '/notice?kind=reply&read=no');
    const nav = flatten(page.nodes).filter(node => node.kind === 'navigation');
    expect(nav.map(node => node.variant)).toEqual(['notice', 'filters']);
    expect(nav[0].items.map(item => [item.label, item.value])).toEqual([['全部通知', '21'], ['回复与提及', '6'], ['收到的喜欢', '0'], ['作者动态', '4'], ['系统通知', undefined], ['站务通知', '3'], ['私信', undefined], ['通知偏好', undefined]]);
    expect(nav[1].items[1]).toMatchObject({ label: '只看未读', href: '/notice?read=no&kind=reply', current: true });
    expect(page.forms).toHaveLength(1);
    expect(page.nodes.some(node => node.kind === 'heading')).toBe(false);
  });

  it('支持列表和单链接容器，明确状态优先；只有唯一匹配的子分类才推断选中', () => {
    const page = parseAppPage(wrap(`<a href="/about">GROWTH &amp; O-COIN WALLET</a><h1 id="title">消息中心</h1>
      <ul><li><a href="/notice">全部通知</a></li><li><a href="?view=staff">站务通知 99+</a></li></ul>
      <div><div class="is-active"><a href="?view=staff">全部</a></div><div><a href="?view=staff&amp;read=no">只看未读</a></div></div>`), '/notice?view=staff&read=no');
    const nodes = flatten(page.nodes);
    const nav = nodes.filter(node => node.kind === 'navigation');
    expect(nav.map(node => node.items.filter(item => item.current).map(item => item.label))).toEqual([['站务通知'], ['全部']]);
    expect(nav[0].items[1].value).toBe('99+');
    expect(nodes.some(node => node.kind === 'heading' && node.anchor === 'title')).toBe(true);
    expect(nodes.some(node => node.kind === 'link' && node.href === '/about')).toBe(true);
  });

  it('不跨正文、表单、下载或站外链接拼接菜单，不损失锚点和普通通知中的内容', () => {
    const page = parseAppPage(wrap(`<h1 id="title">消息中心</h1><nav>
      <a href="/notice">全部通知</a><a href="https://example.test">系统通知2</a>
      <a href="/notice?view=staff">站务通知</a><a download href="/notice">全部通知</a>
      <a href="?view=letters">私信</a></nav>
      <article class="o-message-item"><a href="/notice">全部通知</a><a href="?view=staff">站务通知</a></article>
      <form action="/notice" method="get"><a href="/notice">全部</a><a href="?filter=unread">只看未读</a><button>搜索</button></form>`), '/notice');
    const nodes = flatten(page.nodes);
    expect(nodes.some(node => node.kind === 'navigation')).toBe(false);
    expect(nodes.some(node => node.kind === 'link' && node.external)).toBe(true);
    expect(nodes.some(node => node.kind === 'link' && node.download)).toBe(true);
    expect(nodes.some(node => node.kind === 'heading' && node.anchor === 'title')).toBe(true);
    expect(page.forms).toHaveLength(1);
  });
});

describe('消息中心的页脚与通知主操作', () => {
  const path = '/notice?view=staff';
  const prefs = '<a href="/account?view=settings&amp;tab=notice">通知偏好</a>';
  const nav = '<nav><a href="/notice">全部通知</a><a href="?view=staff">站务通知</a>' + prefs + '</nav>';
  const action = '<a href="?view=staff&amp;id=28">查看通知 →</a>';
  const message = (title: string, extra: string) => parseAppPage(wrap(
    '<article class="o-message-item"><h2>' + title + '</h2><div class="o-message-body">正文</div>' + extra + '</article>'), path).nodes[0];

  it('仅合并导航已覆盖的独立偏好入口，保留页码与下一页目标', () => {
    const page = parseAppPage(wrap(nav + '<section><p>第 1 页</p><p><span>' + prefs +
      '</span></p></section><footer><a href="/account?tab=notice&amp;view=settings">通知偏好</a></footer>'), path);
    const nodes = flatten(page.nodes);
    expect(JSON.stringify(nodes).match(/通知偏好/g)).toHaveLength(1);
    expect(nodes.find(node => node.kind === 'navigation' && node.variant === 'pagination')).toMatchObject({
      items: [{ label: '第 1 页', current: true }],
    });
    const next = parseAppPage(wrap(nav + '<p>第 2 页 ' + prefs + '</p><nav class="o-pagination"><a href="?view=staff&amp;url=3" rel="next">下一页</a></nav>'), path);
    expect(JSON.stringify(next.nodes).match(/通知偏好/g)).toHaveLength(1);
    expect(JSON.stringify(next.nodes)).toContain('第 2 页');
    expect(JSON.stringify(next.nodes)).toContain('/notice?view=staff&url=3');
  });

  it('保留唯一、禁用状态不同、不同目标、带说明或在正文中的偏好入口', () => {
    for (const content of [prefs, '<p>' + prefs + '</p>']) {
      expect(JSON.stringify(parseAppPage(wrap(content), path).nodes)).toContain('通知偏好');
    }
    for (const extra of ['<p>请打开' + prefs + '查看规则。</p>', '<div class="o-message-body">' + prefs + '</div>',
      prefs.replace('tab=notice', 'tab=notice#detail'), prefs.replace('tab=notice', 'tab=other'),
      prefs.replace('<a ', '<a aria-disabled="true" '), prefs.replace('<a ', '<a download ')]) {
      const page = parseAppPage(wrap(nav + '<footer>' + extra + '</footer>'), path);
      expect(JSON.stringify(page.nodes).match(/通知偏好/g)).toHaveLength(2);
    }
  });

  it('普通标题和等价标题链接均可承接查看通知动作，另有表单和独立链接时不丢失', () => {
    for (const title of ['站务标题', '<a href="?id=28&amp;view=staff">站务标题</a>']) {
      const item = message(title, '<div class="o-message-actions">' + action +
        '<a href="/about">帮助</a><form action="/notice" method="get"><button>查询</button></form></div>');
      expect(item).toMatchObject({ kind: 'group', message: { href: '/notice?view=staff&id=28' } });
      expect(JSON.stringify(item)).not.toContain('查看通知');
      expect(JSON.stringify(item)).toContain('帮助');
      expect(JSON.stringify(item)).toContain('"kind":"form"');
    }
  });

  it('内联操作与分页容器不漏掉主目标，也不吞掉下一页或分页说明', () => {
    const item = message('站务', '<p class="o-message-actions"><span>' + action + '</span></p>');
    expect(item).toMatchObject({ message: { href: '/notice?view=staff&id=28' } });
    expect(JSON.stringify(item)).not.toContain('查看通知');
    const page = parseAppPage(wrap(nav + '<nav class="o-pagination"><span>第 1 页</span>' +
      '<a rel="next" href="?view=staff&amp;url=2">下一页</a>' + prefs + '</nav>'), path);
    expect(JSON.stringify(page.nodes).match(/通知偏好/g)).toHaveLength(1);
    expect(page.nodes.find(node => node.kind === 'navigation' && node.variant === 'pagination')).toMatchObject({
      items: [{ label: '第 1 页', current: true }, { direction: 'next', href: '/notice?view=staff&url=2' }], children: [],
    });
  });

  it('本人站务案件更新的查看详情合并到卡片，已读编号与案件目标不混用', () => {
    const cases = parseAppPage(wrap(`<main data-notice-view="notifications">
      <article class="o-message-item" data-message-id="901"><h2>本人站务案件有更新</h2>
        <p><a href="/account?view=cases&amp;id=221#row-221">查看详情 →</a></p></article>
      <article class="o-message-item" data-message-id="902"><h2>本人站务案件有更新</h2>
        <div class="o-message-actions"><a href="/appeal?id=522">查看详情 →</a></div></article></main>`), '/notice');
    expect(cases.nodes[0]).toMatchObject({ message: { messageId: '901', caseUpdate: true, href: '/account?view=cases&id=221#row-221' } });
    expect(cases.nodes[1]).toMatchObject({ message: { messageId: '902', caseUpdate: true, href: '/appeal?id=522' } });
    expect(JSON.stringify(cases.nodes)).not.toContain('查看详情');
  });
  it('站务详情优先于列表，独立入口和消息正文链接保留', () => {
    const item = message('本人站务案件有更新',
      '<div class="o-message-body"><a href="/appeal?id=999">正文查看详情</a></div>' +
      '<footer><a href="/account?view=cases">查看详情 →</a><a href="?view=staff&amp;id=72">查看详情 →</a></footer>');
    expect(item).toMatchObject({ message: { caseUpdate: true, href: '/notice?view=staff&id=72' } });
    expect(JSON.stringify(item)).toContain('/appeal?id=999');
    expect(JSON.stringify(item)).toContain('/account?view=cases');
    expect(message('系统通知', '<p><a href="?view=staff&amp;id=76">查看详情 →</a></p>')).toMatchObject({
      message: { href: '/notice?view=staff&id=76' },
    });
  });
  it('标题和按钮目标不同时，站务详情是主操作，原来的列表链接也保留', () => {
    const list = '/account?view=cases', detail = '/notice?view=staff&id=38';
    for (const [title, target] of [[list, detail], [detail, list]]) {
      const item = message('<a href="' + title + '">本人站务案件有更新</a>', '<a href="' + target + '">查看详情 →</a>');
      expect(item).toMatchObject({ message: { caseUpdate: true, href: detail } });
      expect(JSON.stringify(item)).toContain(list);
    }
  });
  it('仅账户页面明确显示没有处置记录才视为站务空状态', () => {
    const parse = (text: string, path = '/account') => parseAppPage(wrap(text), path).emptyCases;
    const blank = '<p>目前没有处置或申诉记录</p>';
    expect(parse(blank)).toBe(true);
    expect(parse('<h2>处置与申诉</h2><div class="o-account-empty">暂无记录</div>')).toBe(true);
    expect(parse(blank + '<article class="o-case-card">站务</article>')).toBeUndefined();
    expect(parse('<div hidden>' + blank + '</div>')).toBeUndefined();
    expect(parse('<div class="o-account-empty">暂无成长记录</div>')).toBeUndefined();
    expect(parse(blank, '/notice')).toBeUndefined();
  });

  it('保留不同目的地、正文、下载及无法形成整卡的查看入口', () => {
    for (const item of [message('<a href="/msg?id=8">话题</a>', action), message('标题', '<div class="o-message-body">' + action + '</div>'),
      message('标题', action.replace('<a ', '<a download ')), message('标题', action.replace('?view=staff', 'https://example.test/?view=staff')),
      message('标题<strong>强调</strong>', action)]) {
      expect(JSON.stringify(item)).toContain('查看通知');
      expect(item.kind === 'group' && item.message?.href).toBeUndefined();
    }
  });
});

describe('App页面语义与权限', () => {
  it('保留所有覆盖路径的真实参数，拒绝站外与操作端点', () => {
    for (const path of ['/events', '/?view=ranks', '/#home-feedback', '/#app-checkin', '/about', '/account?view=invites', '/user?identity=opaque&url=2', '/wardrobe?type=title', '/appeal', '/register?status=1', '/notice?view=staff&id=actual', '/setup?welcome=1', '/attachment?id=' + 'a'.repeat(32)]) expect(appPagePath(path)).toBe(path);
    for (const path of ['https://example.test/account', '/actions/community', 'http://openorigin.link/account']) expect(() => appPagePath(path)).toThrow();
  });
  it('解析真实卡片/表格/分页，不执行脚本、页面事件或iframe', () => {
    const page = parseAppPage(wrap('<h1>活动</h1><article><h2>投稿榜</h2><p>说明 <a href="/msg?id=42">帖子</a></p><a href="/events?url=2">下一页</a><table><tr><th>排名</th><td>第一</td></tr></table></article><script>fetch("/no-run")</script><iframe src="https://example.test"></iframe>'), '/events');
    const nodes = flatten(page.nodes);
    expect(page.status).toBe('ready'); expect(nodes.some((node) => node.kind === 'table')).toBe(true);
    expect(nodes.some((node) => node.kind === 'link' && node.href === '/events?url=2')).toBe(true);
    expect(JSON.stringify(page)).not.toContain('/no-run'); expect(JSON.stringify(page)).not.toContain('iframe');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('登录、访问校验与未知正文给具体状态，不当成空内容成功', () => {
    expect(parseAppPage('<body data-page="login"><main>登录</main></body>', '/account').status).toBe('login_required');
    expect(parseAppPage('<title>Just a moment</title>', '/wardrobe').status).toBe('unsupported');
    expect(parseAppPage('<p>无正文结构</p>', '/events').issues[0]).toContain('未找到');
  });
  it('排行榜帖子/评论面板都保存，活动隐藏说明通过本地折叠呈现', () => {
    const page = parseAppPage(wrap('<section data-rank-card="all"><h2>全站榜</h2><button data-rank-tab="posts">发帖榜</button><button data-rank-tab="replies">评论榜</button><ol data-rank-panel="posts"><li>发帖第一</li></ol><ol data-rank-panel="replies" hidden><li>评论第一</li></ol></section><button type="button" aria-controls="rules">活动说明</button><div id="rules" hidden><p>参与规则内容</p></div>'), '/?view=ranks');
    const tabs = flatten(page.nodes).find((node) => node.kind === 'tabs');
    expect(tabs?.kind === 'tabs' && tabs.tabs.map((tab) => tab.label)).toEqual(['发帖榜', '评论榜']);
    expect(JSON.stringify(page.nodes)).toContain('评论第一');
    expect(flatten(page.nodes).find((node) => node.kind === 'details')?.kind).toBe('details');
    expect(JSON.stringify(page.nodes)).toContain('参与规则内容');
  });
  it('GET筛选仅采用原可见选项与hidden，不制造分页参数', async () => {
    const page = parseAppPage(wrap('<form method="get"><input name="identity" type="hidden" value="real-dom-identity"><input name="view" type="hidden" value="posts"><label>页码<input name="url" type="number" value="1" required></label><select name="order"><option value="new">最新</option><option value="heat">热度</option></select><button type="submit">前往</button></form>'), '/user?identity=old');
    const result = await send(page, { url: '2', order: 'heat' });
    expect(result).toMatchObject({ kind: 'navigate' });
    const url = new URL(result.kind === 'navigate' ? result.location : '', 'https://openorigin.link');
    expect(url.searchParams.get('identity')).toBe('real-dom-identity'); expect(url.searchParams.get('url')).toBe('2'); expect(url.searchParams.has('page')).toBe(false);
    await expect(send(page, { url: '2', order: 'invented' })).rejects.toMatchObject({ code: 'invalid_input' }); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('hidden/CSRF/operation不进入UI状态，拒绝额外字段与被禁用按钮', async () => {
    const page = parseAppPage(settings, '/account');
    expect(JSON.stringify(page)).not.toContain(csrf); expect(JSON.stringify(page)).not.toContain('test-only-form-csrf'); expect(JSON.stringify(page)).not.toContain('test-only-operation');
    await expect(send(page, { nickname: '新昵称', _csrf: 'override' })).rejects.toMatchObject({ code: 'invalid_input' });
    const locked = parseAppPage(community(true), '/wardrobe');
    expect(locked.forms[0].buttons[0]).toMatchObject({ disabled: true, reason: '等级不足' });
    await expect(send(locked)).rejects.toThrow('等级不足'); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('设置按实际endpoint和原字段提交，明确ok后确认；旧状态不能重用', async () => {
    const page = parseAppPage(settings, '/account'); fetchMock.mockResolvedValue(json({ ok: true, message: '昵称已保存' }));
    await expect(send(page, { nickname: '新昵称' })).resolves.toMatchObject({ kind: 'confirmed', message: '昵称已保存' });
    expect(String(posted()[0][0])).toContain('/actions/settings'); expect(postedBody().get('_csrf')).toBe('test-only-form-csrf');
    expect(postedBody().get('operation_id')).toBe('test-only-operation'); expect(postedBody().get('nickname')).toBe('新昵称');
    await expect(send(page, { nickname: '再次提交' })).rejects.toMatchObject({ code: 'expired' }); expect(posted()).toHaveLength(1);
  });
  it('原data-v2 action逐字保留；未知JS按钮显示原因而不造请求', async () => {
    const page = parseAppPage(community(), '/wardrobe'); fetchMock.mockResolvedValue(json({ message: '服务器确认已领取' }));
    await send(page); expect(postedBody().get('action')).toBe('claim_rendered_item'); expect(postedBody().get('item_id')).toBe('real-dom-item');
    const unknown = parseAppPage(wrap('<button type="button" data-new-action="x">未知操作</button>'), '/wardrobe');
    expect(flatten(unknown.nodes)[0]).toMatchObject({ kind: 'unavailable', label: '未知操作' });
    expect(posted()).toHaveLength(1);
  });
  it('网络中断及无确认字段响应锁住重发；JSON错误不清除客户端输入', async () => {
    const page = parseAppPage(settings, '/account'); fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(send(page, { nickname: '保留输入' })).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
    await expect(send(page, { nickname: '保留输入' })).rejects.toMatchObject({ code: 'expired' });
    const fresh = parseAppPage(settings, '/account'); fetchMock.mockResolvedValueOnce(json({ unknown: true }));
    await expect(send(fresh, { nickname: '保留输入' })).rejects.toMatchObject({ code: 'uncertain' }); expect(posted()).toHaveLength(2);
  });
  it('附件checkout需要确认并核对实际ok+redirect，下载链接只是App回调数据', async () => {
    const id = 'a'.repeat(32), page = parseAppPage(wrap(`<h1>附件</h1><p>当前需Lv2</p><form data-attachment-checkout method="post" action="/attachment?id=${id}"><input type="hidden" name="_csrf" value="test-only-attachment-csrf"><input type="hidden" name="operation_id" value="original-operation"><button type="submit">确认下载</button></form><a data-download-ready href="/attachment?id=${id}&dl=1" download="原文件.zip">保存文件</a>`), `/attachment?id=${id}`);
    await expect(send(page)).rejects.toMatchObject({ code: 'invalid_input' }); expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json({ ok: true, redirect: `/attachment?id=${id}&ready=1` }));
    await expect(send(page, {}, true)).resolves.toMatchObject({ kind: 'confirmed', location: `/attachment?id=${id}&ready=1` });
    expect(flatten(page.nodes).find((node) => node.kind === 'link')).toMatchObject({ download: true, filename: '原文件.zip' });
  });
  it('HTML原生申诉表单使用当前路径与原字段，返回页面无成功证据时不报成功', async () => {
    const page = parseAppPage(wrap('<form method="post"><input name="_csrf" type="hidden" value="original-appeal-csrf"><input name="step" type="hidden" value="verify"><input name="identifier" required><button>验证本人身份</button></form>'), '/appeal');
    fetchMock.mockResolvedValueOnce(new Response(wrap('<h1>本人案件</h1><p>服务器返回案件列表</p>'), { headers: { 'Content-Type': 'text/html' } }));
    await expect(send(page, { identifier: 'test-only' })).resolves.toMatchObject({ kind: 'page', confirmed: false, error: false });
    expect(String(posted()[0][0])).toContain('/appeal'); expect(postedBody().get('step')).toBe('verify');
  });
  it('验证码只改原captcha_id，保留hidden协议且不发送请求', () => {
    const page = parseAppPage(wrap('<form method="post"><input name="_csrf" type="hidden" value="test-only-form-csrf"><input name="captcha_id" type="hidden" value="original-challenge"><input name="verify"><img data-captcha-refresh="/captcha" src="/captcha?challenge=original-challenge"><button>验证</button></form>'), '/appeal');
    const updated = refreshAppPageCaptcha(page, page.forms[0].key);
    expect(updated.forms[0].captcha?.src).toMatch(/\/captcha\?challenge=[a-f0-9]{32}&r=/); expect(fetchMock).not.toHaveBeenCalled();
  });

  it('已签到是完成状态，天数与累计经验按字段分别展示，不开放重复提交', async () => {
    const page = parseAppPage(wrap(`<details data-checkin-widget data-checkin-signed="1">
      <summary>已签到</summary><strong>每日签到</strong><small data-checkin-summary>已连续签到 6 天</small>
      <form data-v2-form method="post"><input type="hidden" name="action" value="daily_checkin">
      <button type="submit" disabled>已签到 +2 O币</button></form>
      <p class="o-checkin-pop-note">连签满 3 天起，每天保底 2–3 O币</p>
      <div data-checkin-calendar data-calendar-lazy="2026-12"></div></details>
      <span data-growth-total>57</span>`), '/#app-checkin');
    expect(page.nodes).toEqual([expect.objectContaining({ kind: 'checkin',
      summary: { signed: true, summary: '已连续签到 6 天', reward: '+2 O币', experience: '57', rules: ['连签满 3 天起，每天保底 2–3 O币'] },
      children: [expect.objectContaining({ kind: 'calendar-panel', initial: 'calendar-2026-12' })],
    })]);
    expect(page.forms).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('签到受限不应误报已签，保留原因及独立帮助链接', () => {
    const page = parseAppPage(wrap(`<details data-checkin-widget>
      <form data-v2-form><input type="hidden" name="action" value="daily_checkin"><input type="hidden" name="operation_id" value="fixture-operation">
      <button type="submit" disabled title="今日未开放">签到</button></form>
      <p class="o-checkin-pop-note"><a href="/about">帮助</a></p></details><strong data-growth-total>0</strong>`), '/#app-checkin');
    expect(page.nodes[0]).toMatchObject({ kind: 'checkin', summary: { signed: false, experience: '0' } });
    expect(JSON.stringify(page.nodes)).toContain('/about');
    expect(page.forms[0].buttons[0]).toMatchObject({ disabled: true, reason: '今日未开放' });
  });
  it('签到日历保留日期空位和签到标记，未开放月份不可请求', async () => {
    const page = parseAppPage(checkin, '/#app-checkin');
    fetchMock.mockResolvedValueOnce(json({ html: `<div class="o-calendar-grid"><span></span><span class="o-calendar-day is-signed is-today">1</span>
      <span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div><button disabled data-calendar-month="2027-01">下月</button>` }));
    const result = await loadAppPageCalendar(page, 'calendar-2026-12');
    expect(result.nodes[0]).toMatchObject({ kind: 'calendar-grid', cells: expect.arrayContaining([expect.objectContaining({ day: '' }), expect.objectContaining({day: '1', signed: true, today: true})]) });
    await expect(loadAppPageCalendar(page, 'calendar-2027-01')).rejects.toThrow();
    expect(posted()).toHaveLength(1);
  });
  it('签到成长只取真实上下文，不展示整站或自动daily_visit；原operation精确发送', async () => {
    const page = parseAppPage(checkin, '/#app-checkin');
    expect(page.title).toBe('签到成长'); expect(JSON.stringify(page.nodes)).not.toContain('无关首页'); expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json({ calendar: '<p>本月记录</p>', streak: 3, xp: 1 }));
    await expect(send(page)).resolves.toMatchObject({ kind: 'confirmed' });
    expect(postedBody().get('action')).toBe('daily_checkin'); expect(postedBody().get('operation_id')).toBe('test-only-checkin-operation'); expect(postedBody().get('not_sent_by_public_call')).toBeNull();
  });
  it('日历只接受原月份，解析返回fragment而不执行script或自动补签', async () => {
    const page = parseAppPage(checkin, '/#app-checkin');
    await expect(loadAppPageCalendar(page, 'calendar-2099-01')).rejects.toBeInstanceOf(Error); expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json({ html: '<div data-checkin-calendar><p>12月日历</p><button data-calendar-month="2026-11">上月</button><form data-v2-form method="post"><input name="action" type="hidden" value="daily_makeup"><input name="operation_id" type="hidden" value="test-only-makeup-operation"><select name="date"><option value="2026-12-01">12月1日</option></select><button type="submit">补签</button></form><script>fetch("/no-run")</script></div>' }));
    const calendar = await loadAppPageCalendar(page, 'calendar-2026-12');
    expect(posted()).toHaveLength(1); expect(postedBody().get('action')).toBe('daily_calendar'); expect(postedBody().get('month')).toBe('2026-12');
    expect(JSON.stringify(calendar.nodes)).toContain('12月日历'); expect(JSON.stringify(calendar.nodes)).not.toContain('/no-run'); expect(calendar.forms).toHaveLength(1);
    fetchMock.mockResolvedValueOnce(json({ calendar: '<p>更新记录</p>', streak: 4, message: '补签已确认' }));
    await submitAppPageForm(page, calendar.forms[0].key, { date: '2026-12-01' }, calendar.forms[0].buttons[0].key);
    expect(postedBody(1).get('action')).toBe('daily_makeup'); expect(postedBody(1).get('date')).toBe('2026-12-01');
  });
  it('意见箱只截取原块；真实讨论GET和返回对象生成App文字回复控件', async () => {
    const page = parseAppPage(feedback() + '<main><h1>不相关内容</h1></main>', '/#home-feedback');
    expect(JSON.stringify(page.nodes)).not.toContain('不相关内容');
    fetchMock.mockResolvedValueOnce(json({ replies: [{ id: 17, content: '讨论内容', author_name: '测试用户', reply_to_name: '被回复的人', author_url: '/user?identity=actual-json-identity', created_label: '刚刚' }] }));
    const discussion = await loadAppPageDiscussion(page, 'discussion-7');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/?ajax=feedback_replies&id=7'); expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
    expect(JSON.stringify(discussion.nodes)).toContain('回复 @被回复的人');
    expect(discussion.forms[0].fields.find((field) => field.name === 'content')?.maxLength).toBe(300);
    fetchMock.mockResolvedValueOnce(json({ reply: { id: 18 }, message: '回复已确认' }));
    await submitAppPageForm(page, discussion.forms[0].key, { content: '回复内容', reply_to_id: '17' }, discussion.forms[0].buttons[0].key);
    expect(postedBody().get('action')).toBe('feedback_reply_create'); expect(postedBody().get('item_id')).toBe('7'); expect(postedBody().get('reply_to_id')).toBe('17');
  });
  it('只读load不产生POST；账号401和未知格式保留明确状态', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 401 })); expect((await loadAppPage('/account')).status).toBe('login_required');
    fetchMock.mockResolvedValueOnce(new Response(wrap('<h1>关于</h1><p>公开说明</p>'), { headers: { 'Content-Type': 'text/html' } })); expect((await loadAppPage('/about')).status).toBe('ready');
    expect(posted()).toHaveLength(0);
  });
  it('帖子管理不重复巨全文或回复正文，保留原可见操作与App返回路径', () => {
    const page = parseAppPage(wrap('<article><h2>目标帖子</h2><div class="o-content">'+ '巨全文'.repeat(2000) +'</div><form data-v2-form method="post"><input name="action" type="hidden" value="report"><input name="id" type="hidden" value="42"><textarea name="reason"></textarea><button>举报</button></form><form data-reply-compose data-v2-form method="post"><textarea name="reply">回复正文</textarea><button>发表回复</button></form><a class="btn" href="/add?edit=42">编辑帖子</a></article>'), '/msg?id=42');
    expect(page.title).toBe('帖子管理与可用操作'); expect(page.forms).toHaveLength(1);
    expect(JSON.stringify(page.nodes)).not.toContain('巨全文'); expect(JSON.stringify(page.nodes)).not.toContain('回复正文');
    expect(flatten(page.nodes).some((node) => node.kind === 'link' && node.href === '/add?edit=42')).toBe(true);
    expect(flatten(page.nodes).some((node) => node.kind === 'link' && node.href === '/msg?id=42')).toBe(true);
  });
  it('意见箱返回资料只绑定有效 ID，重复目标不允许提交', async () => {
    const page = parseAppPage(feedback(), '/#home-feedback');
    const reply = { id: 17, content: '讨论内容', author_name: '测试用户', is_op: true, role_key: 'staff', role_label: '版主' };
    fetchMock.mockResolvedValueOnce(json({ replies: [reply] }));
    const data = await loadAppPageDiscussion(page, 'discussion-7');
    expect(data.composerKey).toBe('feedback-reply-7');
    expect(data.nodes[0]).toMatchObject({ feedbackReply: { id: '17', author: '测试用户', op: true, role: '版主' } });
    fetchMock.mockResolvedValueOnce(json({ replies: [reply, reply] }));
    await expect(loadAppPageDiscussion(page, 'discussion-7')).rejects.toThrow('讨论对象已变化');
    expect(posted()).toHaveLength(0);
  });
  it('反馈仅采用实际can_delete权限生成删除动作，删除前必须确认', async () => {
    const page = parseAppPage(feedback(), '/#home-feedback');
    fetchMock.mockResolvedValueOnce(json({ replies: [{ id: 17, content: '自己可管理的回复', author_name: '自己', can_delete: true }, { id: 18, content: '别人回复', author_name: '别人', can_delete: false }] }));
    const discussion = await loadAppPageDiscussion(page, 'discussion-7');
    const deletion = discussion.forms.find((form) => form.title === '删除讨论回复')!;
    expect(discussion.forms.filter((form) => form.title === '删除讨论回复')).toHaveLength(1);
    await expect(submitAppPageForm(page, deletion.key, {}, deletion.buttons[0].key)).rejects.toMatchObject({ code: 'invalid_input' });
    expect(posted()).toHaveLength(0);
    fetchMock.mockResolvedValueOnce(json({ message: '回复已删除' }));
    await submitAppPageForm(page, deletion.key, {}, deletion.buttons[0].key, { confirmed: true }); expect(postedBody().get('action')).toBe('feedback_reply_delete'); expect(postedBody().get('id')).toBe('17');
  });
  it('注册申请状态与其他原动作可读，专用注册表单只提供明确原因和App路由', async () => {
    const page = parseAppPage(wrap('<section data-application-status="pending"><h1>申请正在审核</h1><p>请等待站务处理。</p><form data-v2-form method="post" action="/actions/community"><input name="action" type="hidden" value="actual_rendered_application_action"><input name="operation_id" type="hidden" value="original-application-operation"><button>查询已提交资料</button></form></section><form data-auth-form method="post" action="/actions/register"><input name="nickname"><input name="password" type="password"><button>注册</button></form>'), '/register?status=1');
    expect(page.status).toBe('ready'); expect(JSON.stringify(page.nodes)).toContain('申请正在审核'); expect(page.forms[0].buttons[0].disabled).toBe(false);
    expect(page.forms[1].buttons[0].disabled).toBe(true); expect(page.forms[1].reason).toContain('专用确认流程');
    await expect(submitAppPageForm(page, page.forms[1].key, {}, page.forms[1].buttons[0].key)).rejects.toThrow('专用确认流程');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(flatten(page.nodes).some((node) => node.kind === 'link' && node.href === '/register?status=1')).toBe(true);
  });
  it('注册查询不是普通登录页，也不会通过通用组件提交凭据', async () => {
    const page = parseAppPage(wrap('<h1>查询申请结果</h1><form class="o-application-query" data-auth-form action="/actions/login" method="post"><input name="identifier"><input name="password" type="password"><button>查询</button></form>'), '/register?status=1');
    expect(page.status).toBe('ready'); expect(page.forms[0].buttons[0].disabled).toBe(true);
    await expect(send(page)).rejects.toThrow('专用确认流程'); expect(fetchMock).not.toHaveBeenCalled();
  });
  it('通知标记已读仅在原表单提供时显式提交，原kind/id/operation不被猜造', async () => {
    const page = parseAppPage(wrap('<h1>站务通知</h1><article class="o-message-item"><h2>消息标题</h2><p>通知正文</p><form data-v2-form method="post" action="/actions/community"><input name="action" type="hidden" value="staff_message_read"><input name="kind" type="hidden" value="staff"><input name="id" type="hidden" value="74"><input name="operation_id" type="hidden" value="original-notice-operation"><button>标为已读</button></form></article>'), '/notice?view=staff&id=74');
    expect(page.status).toBe('ready'); expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json({ message: '服务器确认已读', location: '/notice?view=staff&id=74' })); await send(page);
    expect(postedBody().get('action')).toBe('staff_message_read'); expect(postedBody().get('kind')).toBe('staff'); expect(postedBody().get('id')).toBe('74'); expect(postedBody().get('operation_id')).toBe('original-notice-operation');
    const noForm = parseAppPage(wrap('<h1>通知</h1><p>只有内容，无已读表单。</p>'), '/notice'); expect(noForm.forms).toHaveLength(0);
  });
  it('setup账户完善路径可按实际设置表单提交，未知动作保持具体不可用原因', async () => {
    const page = parseAppPage(wrap('<h1>完善 GitHub 账号</h1><form data-settings-form method="post" action="/actions/actual-setup"><input name="nickname" value="当前昵称"><input name="_csrf" type="hidden" value="original-setup-csrf"><button>保存账号资料</button></form><button type="button" data-unknown="x">其他设置</button>'), '/setup?welcome=1');
    expect(page.status).toBe('ready'); expect(flatten(page.nodes).some((node) => node.kind === 'unavailable' && node.label === '其他设置')).toBe(true);
    fetchMock.mockResolvedValueOnce(json({ ok: true, message: '资料已保存' })); await send(page, { nickname: '新的昵称' });
    expect(String(posted()[0][0])).toContain('/actions/actual-setup'); expect(postedBody().get('_csrf')).toBe('original-setup-csrf');
  });
});

async function mount(html = settings, path = '/account') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('requestAnimationFrame', (_callback: FrameRequestCallback) => 1); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  fetchMock.mockResolvedValueOnce(new Response(html, { headers: { 'Content-Type': 'text/html' } }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const props = { path, user: { name: '测试', profileUrl: '/user?identity=test' }, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), onDownload: vi.fn() };
  await act(async () => root!.render(createElement(ForumPage, props))); return props;
}
async function type(name: string, value: string) {
  const input = host!.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function click(selector: string) { await act(async () => host!.querySelector<HTMLButtonElement>(selector)!.click()); }
describe('ForumPage App控件与返回保护', () => {
  it('提交失败与刷新保留输入，未知结果不显示假成功或网页入口', async () => {
    await mount(); await type('nickname', '保留草稿'); fetchMock.mockResolvedValueOnce(json({ error: '校验已过期' }, 403));
    await click('button[type=submit]');
    expect(host!.querySelector<HTMLInputElement>('[name=nickname]')!.value).toBe('保留草稿'); expect(host!.querySelector('[role=alert]')!.textContent).toContain('校验已过期');
    fetchMock.mockResolvedValueOnce(new Response(settings, { headers: { 'Content-Type': 'text/html' } }));
    await click('button[aria-label="刷新页面数据"]'); expect(host!.querySelector<HTMLInputElement>('[name=nickname]')!.value).toBe('保留草稿');
    expect(host!.querySelector('iframe')).toBeNull(); expect(host!.textContent).not.toMatch(/完整网页|完整页面|网页版/); expect(posted()).toHaveLength(1);
  });
  it('有草稿的原生back设置ooHandledByScreen，App返回也先确认，登录覆盖层时不抢返回', async () => {
    const props = await mount(); await type('nickname', '未保存');
    const event = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
    await act(async () => window.dispatchEvent(event)); expect(event.ooHandledByScreen).toBe(true); expect(event.defaultPrevented).toBe(true); expect(props.onBack).not.toHaveBeenCalled();
    expect(host!.querySelector('[aria-label="离开未保存表单"]')).not.toBeNull();
    await click('.oo-forum-dialog footer button');
    await act(async () => root!.render(createElement(ForumPage, { ...props, active: false })));
    const inactive = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
    await act(async () => window.dispatchEvent(inactive)); expect(inactive.ooHandledByScreen).toBeUndefined();
    await act(async () => root!.render(createElement(ForumPage, { ...props, active: true })));
    host!.setAttribute('inert', ''); const behind = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
    await act(async () => window.dispatchEvent(behind)); expect(behind.ooHandledByScreen).toBeUndefined(); host!.removeAttribute('inert');
    await click('button[aria-label="返回"]'); expect(props.onBack).not.toHaveBeenCalled();
    await act(async () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.oo-forum-dialog button')).find((button) => button.textContent === '放弃输入并离开')!.click()); expect(props.onBack).toHaveBeenCalledOnce();
  });
  it('附件下载与站内链接使用明确回调，不打开原站窗口', async () => {
    const props = await mount(wrap('<h1>附件</h1><a href="/attachment?id=actual&dl=1" download="test.zip">保存文件</a><a href="/about">了解社区</a>'), '/attachment?id=actual');
    await act(async () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.oo-forum-link')).find((button) => button.textContent === '保存文件')!.click()); expect(props.onDownload).toHaveBeenCalledWith('/attachment?id=actual&dl=1', 'test.zip');
    await act(async () => Array.from(host!.querySelectorAll<HTMLButtonElement>('.oo-forum-link')).find((button) => button.textContent === '了解社区')!.click()); expect(props.onNavigate).toHaveBeenCalledWith('/about'); expect(posted()).toHaveLength(0);
  });
});
