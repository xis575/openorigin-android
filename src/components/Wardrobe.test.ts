import { act, createElement, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { parseAppPage, submitAppPageForm } from '../lib/app-page';
import ForumPage from './ForumPage';

vi.mock('konsta/react', () => ({ Button: ({ children }: ComponentProps<'button'>) => createElement('button', null, children) }));

const frame = (id: number, extra: string) => '<article data-item="frame_' + id + '" data-name="装扮' + id + '" data-condition="Lv' + id + ' 起解锁">' +
  '<button data-try-item aria-pressed="' + (id === 1) + '"><span class="o-avatar"><img src="/assets/avatar.png">' +
  '<svg class="w-avatar-art" xmlns="http://www.w3.org/2000/svg" onload="injected()"><path d="M1 1h10" stroke="url(https://example.test/t.svg)"/>' +
  '<foreignObject><p>BAD-TEXT</p></foreignObject><script>injected()</script></svg></span></button>' +
  '<p class="w-card-desc">简介</p>' + extra +
  '<template><div class="w-fit-samples"><small>40px</small><small>96px</small><small>32000px</small></div>' +
  '<img onerror="injected()" src="https://example.test/hidden.jpg"></template></article>';
const login = '<a href="/login">登录查看权益</a>';
const pageHtml = (action = login) => '<main data-wardrobe><header class="w-page-heading"><h1>头像框</h1><a href="/account">我的成长</a></header>' +
  '<nav class="w-tabs"><a href="/wardrobe" aria-current="page">头像框</a><a href="/wardrobe?tab=titles">装饰称号</a></nav>' +
  '<div class="w-current"><h2>成员</h2><div class="w-current-summary">头像框：未佩戴<br>称号：未佩戴</div></div>' +
  '<div data-fitting-art></div><section class="w-section"><header class="w-section-header"><h2>成长系列</h2></header>' +
  frame(1, action) + frame(2, login) + '</section><details class="w-legacy"><summary>经典称号</summary><article data-item="title" data-name="好奇">' +
  '<button data-try-item><span class="o-cosmetic-title o-title-mint">好奇</span></button><p class="w-card-status">免费领取</p>' + login + '</article></details></main>';
const fixtureForm = '<form action="/actions/fixture-wardrobe" data-wardrobe-form>' +
  '<input type="hidden" name="_csrf" value="synthetic-fixture"><input type="hidden" name="item" value="server-item">' +
  '<button type="submit" name="omit" value="skip">佩戴</button></form>';
const submit = (html: string) => {
  const page = parseAppPage(pageHtml(html), '/wardrobe');
  const form = page.forms[0];
  return () => submitAppPageForm(page, form.key, {}, form.buttons[0].key);
};
afterEach(() => vi.unstubAllGlobals());

it('只用清洗后的图像与白名单预览尺寸，不载入模板 HTML 或泄露表单字段', () => {
  const page = parseAppPage(pageHtml(fixtureForm), '/wardrobe');
  const node = page.nodes[0];
  expect(node.kind).toBe('wardrobe');
  if (node.kind !== 'wardrobe') throw new Error('Expected a wardrobe');
  expect(node.data.groups.map(group => group.items.length)).toEqual([2, 1]);
  const item = node.data.groups[0].items[0];
  expect(item.sizes).toEqual([40, 96]);
  expect(item.actions[0].kind).toBe('form');
  const decoded = decodeURIComponent(item.image!);
  expect(decoded).toContain('<path');
  expect(decoded).not.toMatch(/onload|foreignObject|example\.test|script|BAD-TEXT/i);
  expect(JSON.stringify(page)).not.toMatch(/hidden\.jpg|synthetic-fixture|server-item/);
});

it('试戴和还原仅影响本地，账号权益入口去重，类别切换复用当前层', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const fetcher = vi.fn(async () => new Response(pageHtml(), { headers: { 'Content-Type': 'text/html' } }));
  vi.stubGlobal('fetch', fetcher);
  const original = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  const onLogin = vi.fn(), onSelectSection = vi.fn();
  const host = document.createElement('div'), root = createRoot(host);
  document.body.append(host);
  const click = async (selector: string) => {
    const button = host.querySelector<HTMLButtonElement>(selector);
    expect(button, selector).toBeTruthy();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(createElement(ForumPage, {
      path: '/wardrobe', user: null, onNavigate: vi.fn(), onLogin, onDownload: vi.fn(), onBack: vi.fn(), onSelectSection,
    })));
    expect(host.querySelectorAll('.oo-closet-group article')).toHaveLength(3);
    expect(host.textContent?.match(/登录查看权益/g)).toHaveLength(1);
    expect(host.querySelector('.oo-fitting strong')?.textContent).toBe('装扮1');
    await click('[aria-label="试戴装扮2"]');
    expect(host.querySelector('.oo-fitting strong')?.textContent).toBe('装扮2');
    expect(host.querySelector('.oo-fitting')?.textContent).toContain('Lv2 起解锁');
    await click('[aria-label="96px"]');
    expect(host.querySelector<HTMLElement>('.oo-fitting .oo-closet-frame')?.style.width).toBe('96px');
    await click('[aria-label="试戴好奇"]');
    expect(host.querySelector('.oo-fitting .oo-closet-title')?.textContent).toBe('好奇');
    await click('.oo-fitting > div:last-child > button');
    expect(host.querySelector('.oo-fitting strong')?.textContent).toBe('装扮1');
    expect(host.querySelector('.oo-closet-member')?.textContent).toContain('头像框：未佩戴 · 称号：未佩戴');
    await click('.oo-closet-member > button:not(.oo-forum-link)');
    expect(onLogin).toHaveBeenCalledTimes(1);
    await click('.oo-closet nav button:nth-child(2)');
    expect(onSelectSection).toHaveBeenCalledWith('/wardrobe?tab=titles');
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    HTMLElement.prototype.scrollTo = original;
  }
});

it('仅模拟服务端明示的 POST 表单字段、JSON 回执和同站返回；重复提交失效', async () => {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, location: '/wardrobe?tab=titles', message: '已确认' }));
  vi.stubGlobal('fetch', fetcher);
  const send = submit(fixtureForm);
  await expect(send()).resolves.toMatchObject({ kind: 'confirmed', location: '/wardrobe?tab=titles' });
  expect(fetcher.mock.calls[0][0]).toMatch(/\/actions\/fixture-wardrobe$/);
  const init = fetcher.mock.calls[0][1];
  expect(init).toMatchObject({ method: 'POST', headers: { Accept: 'application/json' } });
  expect(Array.from((init.body as FormData).entries())).toEqual([['_csrf', 'synthetic-fixture'], ['item', 'server-item']]);
  await expect(send()).rejects.toMatchObject({ requiresReload: true });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('缺校验、禁用和站外表单不可提交；缺少明确成功和返回地址不冒充成功', async () => {
  const fetcher = vi.fn(async () => Response.json({ message: '已保存' }));
  vi.stubGlobal('fetch', fetcher);
  for (const form of [fixtureForm.replace('synthetic-fixture', ''), fixtureForm.replace('type="submit"', 'type="submit" disabled'),
    fixtureForm.replace('/actions/', 'https://example.test/actions/')]) {
    await expect(submit(form)()).rejects.toBeTruthy();
  }
  expect(fetcher).not.toHaveBeenCalled();
  await expect(submit(fixtureForm)()).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
});
