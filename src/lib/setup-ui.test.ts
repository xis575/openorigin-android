import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAppPage, submitAppPageForm, type AppPageData, type AppPageNode, type AppPageValues } from './app-page';

// Synthetic layout only. Never read a captured page, a local account, or a real server.
const csrf = 'settings-page-fixture-only-012345';
const wrap = (content: string) => '<html><head><meta name="csrf-token" content="' + csrf +
  '"></head><body data-page="setup"><main class="o-setup-page">' + content + '</main></body></html>';
const heading = '<header class="o-setup-head"><h1>个人设置</h1><div class="o-setup-head-links"><a href="/user?identity=fixture">个人主页</a></div></header>';
const avatar = '<form class="o-setup-avatar-form" method="post" enctype="multipart/form-data" data-settings-form data-avatar-dropzone action="/actions/tou">' +
  '<label class="o-setup-avatar-trigger" for="avatar"><span data-profile-avatar><img src="/test/avatar.png" alt="头像"></span></label>' +
  '<input class="o-visually-hidden" id="avatar" type="file" data-avatar-auto-submit name="img" required accept="image/jpeg,image/png,image/webp,image/gif">' +
  '<button class="o-visually-hidden" type="submit">上传头像</button><output class="o-settings-result"></output></form>';
const who = '<div class="o-setup-who"><div class="o-setup-who-name"><h2 data-profile-name>演示用户</h2><span class="o-level">Lv3</span></div>' +
  '<div class="o-setup-uid-row"><span class="o-setup-uid-pill">UID <strong data-account-uid>00781234</strong></span>' +
  '<button type="button" data-copy-uid="00781234">复制</button><button type="button" data-save-uid="00781234">保存</button></div>' +
  '<label for="avatar">更换头像</label><output data-uid-feedback>网页复制反馈</output><small class="o-setup-avatar-hint">网页头像提示</small></div>';
const top = '<div class="o-setup-profile-top">' + avatar + who + '</div>';
const crop = '<dialog id="o-avatar-crop-dialog"><p>原网站裁剪器</p><button type="button">网页确认上传</button></dialog>';
const profile = '<form class="o-setup-profile-form" method="post" data-settings-form action="/actions/setup">' +
  '<label for="nickname">昵称</label><input id="nickname" name="nickname" value="演示用户" required maxlength="32">' +
  '<label for="jiesao">简介</label><input id="jiesao" name="jiesao" value="一段介绍" maxlength="50">' +
  '<button type="submit">保存资料</button><output class="o-settings-result"></output></form>';
const password = '<label>当前密码<input name="current_password" type="password" required autocomplete="current-password"></label>';
const security = '<section class="o-setup-security"><h2>账号安全</h2>' +
  '<details class="o-setup-row"><summary class="o-setup-row-head"><div class="o-setup-row-info"><strong>绑定邮箱</strong>' +
  '<span><a class="__cf_email__" data-cfemail="placeholder">[email protected]</a></span></div><span class="o-setup-row-act">更改</span></summary>' +
  '<div class="o-setup-row-body"><form data-v2-form method="post" action="/actions/community">' +
  '<input type="hidden" name="action" value="fixture_email"><label>新邮箱<input type="email" name="email" required></label>' + password +
  '<button type="submit">验证邮箱</button></form></div></details>' +
  '<details class="o-setup-row"><summary class="o-setup-row-head"><div class="o-setup-row-info"><strong>登录密码</strong><span>定期更换</span></div>' +
  '<span class="o-setup-row-act">修改</span></summary><div class="o-setup-row-body"><form data-settings-form method="post" action="/actions/pass">' +
  '<input class="o-visually-hidden" name="account_uid" value="00781234" autocomplete="username">' + password +
  '<label>新密码<input name="password" type="password" required autocomplete="new-password"></label><button type="submit">修改密码</button></form></div></details>' +
  '<div class="o-setup-row is-static"><div class="o-setup-row-head"><div class="o-setup-row-info"><strong>GitHub</strong><span>已绑定</span></div>' +
  '<div class="o-setup-gh-act"><details class="o-setup-gh-unlink"><summary>解除关联</summary><form data-github-form method="post" action="/auth/github/unlink">' +
  password + '<button type="submit">解除关联</button></form></details></div></div></div></section>';
const markup = wrap(heading + '<section class="o-setup-card">' + top + crop + profile + '</section>' + security);
const parse = (body = markup) => parseAppPage(body, '/setup');
const flatten = (nodes: AppPageNode[]): AppPageNode[] => nodes.flatMap(node => [node, ...('children' in node ? flatten(node.children) : [])]);
const identity = (page: AppPageData) => flatten(page.nodes).find(node => node.kind === 'identity-card')?.identity;
const submit = (page: AppPageData, label: string, values: AppPageValues) => {
  const form = page.forms.find(f => f.buttons.some(b => b.label === label))!;
  return submitAppPageForm(page, form.key, values, form.buttons.find(b => b.label === label)!.key);
};
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset().mockRejectedValue(new Error('Unexpected test request'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
function nextReply(data: unknown) {
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
}
function request(index: number, endpoint: string) {
  const [url, init] = fetchMock.mock.calls[index];
  expect(String(url).replace(/^\/forum\//, '/')).toBe(endpoint);
  expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
  expect(init?.body).toBeInstanceOf(FormData);
  return init!.body as FormData;
}

describe('个人设置 /setup（合成结构）', () => {
  it('头像与 UID 合并成唯一身份卡，关联真实上传表单和个人主页，隐去站点裁剪弹层', () => {
    const page = parse(), nodes = flatten(page.nodes);
    expect(page).toMatchObject({ status: 'ready', title: '个人设置', sourcePath: '/setup' });
    expect(nodes.filter(node => node.kind === 'identity-card')).toHaveLength(1);
    const card = identity(page)!;
    expect(card).toMatchObject({ name: '演示用户', level: 'Lv3', uid: '00781234', copy: true, save: true,
      avatar: 'https://openorigin.link/test/avatar.png', profile: '/user?identity=fixture' });
    const upload = page.forms.find(form => form.key === card.uploadKey)!;
    expect(upload).toMatchObject({ title: '上传头像', fields: [{ name: 'img', type: 'file', required: true,
      accept: 'image/jpeg,image/png,image/webp,image/gif' }], buttons: [{ label: '上传头像', disabled: false }] });
    expect(nodes.some(node => node.kind === 'form' && node.formKey === card.uploadKey)).toBe(false);
    expect(nodes.some(node => node.kind === 'member-id' || node.kind === 'link' && node.href === card.profile)).toBe(false);
    expect(JSON.stringify(page)).not.toMatch(/原网站裁剪器|网页确认上传|网页头像提示|网页复制反馈|settings-page-fixture/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('保留资料字段原名、字数和必填条件，隐藏密码自动填充所需的账号字段', async () => {
    const page = parse();
    expect(page.forms).toHaveLength(5);
    expect(page.forms.find(f => f.title === '保存资料')?.fields).toMatchObject([
      { name: 'nickname', initial: '演示用户', label: '昵称', required: true, maxLength: 32 },
      { name: 'jiesao', initial: '一段介绍', label: '简介', required: false, maxLength: 50 },
    ]);
    expect(page.forms.find(f => f.title === '修改密码')?.fields).toMatchObject([
      { name: 'current_password', type: 'password', initial: '' }, { name: 'password', type: 'password', initial: '' },
    ]);
    await expect(submit(page, '保存资料', { nickname: ' ' })).rejects.toThrow('昵称');
    await expect(submit(page, '保存资料', { jiesao: '长'.repeat(51) })).rejects.toThrow('简介');
    await expect(submit(page, '修改密码', { account_uid: 'other' })).rejects.toThrow('未提供的字段');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('邮箱、密码和 GitHub 使用独立的安全设置行，脱敏提示不可反推，解除绑定须先确认', async () => {
    const page = parse();
    const rows = flatten(page.nodes).filter(node => node.kind === 'security-row');
    expect(rows.map(row => row.item)).toMatchObject([
      { title: '绑定邮箱', caption: '邮箱地址已隐藏', symbol: 'email', action: '更改' },
      { title: '登录密码', caption: '定期更换', symbol: 'password', action: '修改' },
      { title: 'GitHub', caption: '已绑定', symbol: 'github' },
    ]);
    expect(JSON.stringify(page)).not.toContain('[email protected]');
    expect(rows.map(row => flatten(row.children).filter(n => n.kind === 'form').map(n => n.formKey))).toEqual(
      ['验证邮箱', '修改密码', '解除关联'].map(label => [page.forms.find(form => form.title === label)?.key]));
    await expect(submit(page, '解除关联', { current_password: 'fixture-only' })).rejects.toThrow('确认');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['[email protected]', '邮箱地址已隐藏'],
    ['<span data-cfemail="dummy">替代文字</span>', '邮箱地址已隐藏'],
    ['m***@example.test', 'm***@example.test'],
  ])('邮箱摘要按页面展示的可见程度处理：%s', (source, expected) => {
    const page = parse(markup.replace(/<a class="__cf_email__".*?<\/a>/, source));
    const row = flatten(page.nodes).find(n => n.kind === 'security-row' && n.item.symbol === 'email');
    expect(row).toMatchObject({ item: { caption: expected } });
  });

  it('头像和资料仅在显式提交时发送各自字段；PNG/WebP 等文件不与昵称表单混用', async () => {
    const page = parse();
    await expect(submit(page, '上传头像', {})).rejects.toThrow('请选择');
    expect(fetchMock).not.toHaveBeenCalled();
    const img = new File(['synthetic-image'], 'avatar.webp', { type: 'image/webp' });
    nextReply({ ok: true, message: '头像已保存' });
    await expect(submit(page, '上传头像', { img: [img] })).resolves.toMatchObject({ kind: 'confirmed', message: '头像已保存' });
    const body = request(0, '/actions/tou');
    expect([...body.keys()].sort()).toEqual(['_csrf', 'img']);
    expect(body.get('_csrf')).toBe(csrf);
    expect(body.get('img')).toMatchObject({ name: 'avatar.webp', size: img.size, type: img.type });
    nextReply({ ok: true });
    await expect(submit(page, '保存资料', { nickname: '新昵称', jiesao: '新简介' })).resolves.toMatchObject({ kind: 'confirmed' });
    expect(Object.fromEntries(request(1, '/actions/setup'))).toEqual({ _csrf: csrf, nickname: '新昵称', jiesao: '新简介' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('邮箱沿用站点提供的动作，密码沿用隐藏账号；设置接口缺少 ok 时不能报成功', async () => {
    const page = parse();
    nextReply({ ok: true });
    await submit(page, '验证邮箱', { email: 'fixture@example.test', current_password: 'test-only' });
    expect(Object.fromEntries(request(0, '/actions/community'))).toEqual({
      _csrf: csrf, action: 'fixture_email', email: 'fixture@example.test', current_password: 'test-only',
    });
    nextReply({ message: '模糊结果' });
    await expect(submit(page, '修改密码', { current_password: 'before-test', password: 'after-test' })).rejects.toMatchObject({ code: 'uncertain' });
    expect(Object.fromEntries(request(1, '/actions/pass'))).toEqual({
      _csrf: csrf, account_uid: '00781234', current_password: 'before-test', password: 'after-test',
    });
  });

  it('只显示页面实际允许的 UID 操作，不臆造上传、站外头像和安全设置', () => {
    const partial = who.replace('data-copy-uid="00781234"', 'disabled data-copy-uid="00781234"').replace('data-save-uid="00781234"', 'data-save-uid="998877"');
    const page = parse(wrap(heading + '<div class="o-setup-profile-top">' + partial + '</div>'));
    expect(identity(page)).toMatchObject({ uid: '00781234', copy: false, save: false });
    expect(identity(page)?.uploadKey).toBeUndefined();
    expect(page.forms).toHaveLength(0);
    expect(identity(parse(markup.replace('/test/avatar.png', 'https://cdn.invalid/other.png')))?.avatar).toBeUndefined();
    expect(flatten(page.nodes).some(n => n.kind === 'security-row')).toBe(false);
  });

  it('缺少 UID、存在冲突 UID 或附加控件时保留独立表单，不能吞掉未知操作', () => {
    for (const changed of [
      top.replace('data-account-uid', 'data-unused'),
      top.replace('</strong>', '</strong><strong data-account-uid>987654</strong>'),
      top.replace('class="o-setup-who">', 'class="o-setup-who"><button type="button">额外操作</button>'),
      top.replace('name="img"', 'name="other"'),
    ]) {
      const page = parse(wrap(heading + changed + crop + profile));
      expect(identity(page)).toBeUndefined();
      expect(page.forms).toHaveLength(2);
      expect(page.forms.some(form => form.title === '保存资料')).toBe(true);
      if (changed.includes('额外操作')) expect(flatten(page.nodes)).toContainEqual(expect.objectContaining({ kind: 'unavailable', label: '额外操作' }));
    }
  });

  it('旧 /account 布局仍解析独立 UID 和头像表单，不会转为新版大卡', () => {
    const legacy = wrap('<header><h1>个人设置</h1><a href="/">← 返回</a></header>' +
      '<section class="o-settings-identity">' + avatar.replace('o-setup-avatar-form', 'o-settings-avatar-form') +
      '<div class="o-settings-person-name"><h2>旧资料</h2><span>Lv2</span></div>' +
      '<div class="o-settings-login-id"><span>UID</span><strong>004233</strong><button type="button">复制 UID</button></div></section>');
    const page = parseAppPage(legacy, '/account?view=settings'), nodes = flatten(page.nodes);
    expect(identity(page)).toBeUndefined();
    expect(nodes.find(n => n.kind === 'member-id')).toMatchObject({ uid: '004233', name: '旧资料' });
    expect(nodes.some(n => n.kind === 'back')).toBe(true);
    expect(page.forms[0].fields).toMatchObject([{ name: 'img', type: 'file' }]);
  });
});
