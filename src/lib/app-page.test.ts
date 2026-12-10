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
    fetchMock.mockResolvedValueOnce(json({ replies: [{ id: 17, content: '讨论内容', author_name: '测试用户', author_url: '/user?identity=actual-json-identity', created_label: '刚刚' }] }));
    const discussion = await loadAppPageDiscussion(page, 'discussion-7');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/?ajax=feedback_replies&id=7'); expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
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
