import { act, createElement, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { parseAppPage, submitAppPageForm } from '../lib/app-page';
import ForumPage from './ForumPage';

vi.mock('konsta/react', () => ({ Button: ({ children, disabled }: ComponentProps<'button'>) => createElement('button', { disabled }, children) }));
const path = '/user?identity=someone&view=followers';
const row = '<article class="o-ui-follow-person"><span class="o-avatar"><img src="/assets/a.png"></span><div>' +
  '<h2><a href="/user?identity=fixture">成员甲</a><span class="o-level">Lv2</span><span class="o-cosmetic-title">个人称号</span></h2>' +
  '<p>介绍</p><small class="o-flw-time">1小时前 关注</small></div>' +
  '<form method="post" data-v2-form action="/actions/community"><input type="hidden" name="action" value="follow_author">' +
  '<input type="hidden" name="identity" value="fixture"><input type="hidden" name="desired_state" value="0"><button type="submit">取消关注</button></form></article>';
const html = '<main>' + row + '</main>';
const token = '<meta name="csrf-token" content="synthetic-members-fixture">';
afterEach(() => vi.unstubAllGlobals());

it('成员整行进入原页面，关注操作独立，缺失凭据禁用', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { headers: { 'Content-Type': 'text/html' } })));
  const scroll = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  const host = document.createElement('div'), root = createRoot(host);
  const onNavigate = vi.fn();
  document.body.append(host);
  try {
    await act(async () => root.render(createElement(ForumPage, { user: null, path, onNavigate, onLogin: vi.fn(), onDownload: vi.fn(), onBack: vi.fn() })));
    const entry = host.querySelector<HTMLButtonElement>('.oo-member-row > button')!;
    expect(entry.textContent).toContain('成员甲Lv2个人称号介绍1小时前 关注');
    expect(entry.querySelector('form')).toBeNull();
    expect(host.querySelector<HTMLButtonElement>('.oo-member-row form button')?.disabled).toBe(true);
    await act(async () => entry.click());
    expect(onNavigate).toHaveBeenCalledWith('/user?identity=fixture');
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove(); HTMLElement.prototype.scrollTo = scroll;
  }
});

it('有校验上下文的原表单保留身份与目标状态，不生成额外操作', async () => {
  const page = parseAppPage(token + html, path);
  const form = page.forms[0];
  const mock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ active: false, ok: true }));
  vi.stubGlobal('fetch', mock);
  await submitAppPageForm(page, form.key, {}, form.buttons[0].key);
  expect(Object.fromEntries(mock.mock.calls[0][1].body as FormData)).toMatchObject({
    action: 'follow_author', identity: 'fixture', desired_state: '0', _csrf: 'synthetic-members-fixture',
  });
  expect(page.forms).toHaveLength(1);
});

it('标题含额外链接时沿用通用结构，简介中的链接也不会吞掉', () => {
  const legacy = parseAppPage(html.replace('</h2>', '<a href="/about">规则</a></h2>'), path);
  expect(JSON.stringify(legacy.nodes)).not.toContain('member-row');
  expect(JSON.stringify(legacy.nodes)).toContain('/about');
  const member = parseAppPage(html.replace('介绍', '<a href="/about">介绍</a>'), path);
  expect(JSON.stringify(member.nodes)).toContain('member-row');
  expect(JSON.stringify(member.nodes)).toContain('/about');
});
