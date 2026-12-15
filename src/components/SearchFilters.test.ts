import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchFilters from './SearchFilters';
import CommunityHeader from './CommunityHeader';

const sections = [{ id: 13, name: '新手指南', description: '' }, { id: 21, name: '技术讨论', description: '' }];
let host: HTMLDivElement, root: Root;
const onApply = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  onApply.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function mount(boards = sections) {
  await act(async () => root.render(createElement(SearchFilters, {
    sections: boards, section: 13, query: '移动端', value: { author: '作者甲', scope: 'all', attach: '0', level: 'public' },
    onClose: vi.fn(), onApply,
  })));
}
async function submit() {
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
}

describe('搜索条件局部编辑', () => {
  it.each(['关键词', '作者'])('仅清除%s，留在输入框中，不提前发起搜索', async label => {
    await mount();
    const input = host.querySelector<HTMLInputElement>('input[placeholder="' + (label === '关键词' ? '搜索帖子或讨论' : '作者昵称或 UID') + '"]')!;
    const clear = host.querySelector<HTMLButtonElement>('button[aria-label="清除' + label + '"]');
    expect(clear).not.toBeNull();
    clear!.focus();
    await act(async () => clear!.click());
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(onApply).not.toHaveBeenCalled();
    await submit();
    expect(onApply).toHaveBeenCalledExactlyOnceWith(label === '关键词' ? '' : '移动端', {
      author: label === '作者' ? undefined : '作者甲', scope: 'all', attach: '0', level: 'public',
    }, 13);
  });

  it('板块数据刷新时保留刚选的板块，显示值和提交值一致', async () => {
    await mount();
    const board = host.querySelector('select')!;
    await act(async () => { board.value = '21'; board.dispatchEvent(new Event('change', { bubbles: true })); });
    await mount([sections[0]]);
    expect(board.value).toBe('21');
    expect(board.selectedOptions[0].textContent).toContain('#21');
    await submit();
    expect(onApply).toHaveBeenLastCalledWith('移动端', expect.anything(), 21);
    await mount();
    expect(board.selectedOptions[0].textContent).toBe('技术讨论');
  });

  it('与论坛搜索输入长度一致，首页清空后可直接重新输入', async () => {
    await mount();
    expect(host.querySelector<HTMLInputElement>('input[placeholder="搜索帖子或讨论"]')?.maxLength).toBe(128);
    expect(host.querySelector<HTMLInputElement>('input[placeholder="作者昵称或 UID"]')?.maxLength).toBe(32);
    const onClear = vi.fn();
    await act(async () => root.render(createElement(CommunityHeader, {
      value: '移动端', onValue: vi.fn(), onSubmit: vi.fn(), onClear, onFilters: vi.fn(), formRef: { current: null },
    })));
    const search = host.querySelector<HTMLInputElement>('#community-search')!;
    expect(search.maxLength).toBe(128);
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-cool-search-clear')!.click());
    expect(onClear).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(search);
  });
});
