import { act, createElement, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import ForumPage from './ForumPage';

vi.mock('konsta/react', () => ({ Button: ({ children, disabled }: ComponentProps<'button'>) => createElement('button', { disabled }, children) }));
const row = (id: number, title: string) => '<li data-history-page-row="' + id + '"><h3>' + title + '</h3><a href="/msg?id=' + id +
  '#read">阅读帖子</a><time>昨天</time><button data-history-page-remove="' + id + '">移除</button></li>';
const page = '<main><div data-history-page-toolbar><label><input data-history-record-toggle type="checkbox" checked>记录浏览足迹</label>' +
  '<button data-history-page-clear>清空全部足迹</button></div><ul>' + row(41, 'Android 笔记') + row(42, '阅读示例') + '</ul>' +
  '<form method="get"><label>关键词<input name="draft"></label><button type="submit">前往</button></form></main>';

it('足迹筛选忽略大小写和首尾空格，清除恢复；不请求、不丢表单和控件，换号重置', async () => {
  const original = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = vi.fn();
  const fetcher = vi.fn(async () => new Response(page, { headers: { 'Content-Type': 'text/html' } }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetcher);
  const host = document.createElement('div'), root = createRoot(host), onNavigate = vi.fn();
  document.body.append(host);
  const show = async (name: string) => act(async () => root.render(createElement(ForumPage, {
    path: '/user?view=history', user: { name, profileUrl: '/user?identity=' + name }, onNavigate,
    onBack: vi.fn(), onLogin: vi.fn(), onDownload: vi.fn(),
  })));
  const search = () => host.querySelector<HTMLInputElement>('input[aria-label="搜索本页足迹"]')!;
  const type = async (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  try {
    await show('A');
    await type(search(), '  aNDRoid ');
    expect(host.querySelectorAll('.oo-trail')).toHaveLength(1);
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-trail-open')!.click());
    expect(onNavigate).toHaveBeenCalledWith('/msg?id=41#read');
    const draft = host.querySelector<HTMLInputElement>('form input')!;
    await type(draft, '未完成');
    await type(search(), '不匹配');
    expect(host.querySelectorAll('.oo-trail')).toHaveLength(0);
    expect(host.textContent).toContain('本页没有匹配的足迹');
    expect(host.querySelectorAll('.oo-trail-control')).toHaveLength(2);
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="清除筛选"]')!.click());
    expect(host.querySelectorAll('.oo-trail')).toHaveLength(2);
    expect(host.querySelector('form input')).toBe(draft);
    expect(draft.value).toBe('未完成');
    await type(search(), '示例');
    expect(fetcher).toHaveBeenCalledTimes(1);
    await show('B');
    expect(search().value).toBe('');
    expect(host.querySelectorAll('.oo-trail')).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove(); HTMLElement.prototype.scrollTo = original; vi.unstubAllGlobals();
  }
});
