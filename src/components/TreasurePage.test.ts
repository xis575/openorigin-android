import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TreasurePage, { type TreasurePageProps } from './TreasurePage';
import type { TreasureData } from '../lib/forum';

const data: TreasureData = { title: '看看我们发现了什么', periodLabel: '近 7 天附件下载排行', items: [
  { rank: 1, name: 'model-tools.zip', extension: 'ZIP', topicTitle: '模型工具', topicPath: '/msg?id=101', downloads: 1234, downloadLabel: '1,234 次', accessNotice: 'Lv1' },
  { rank: 2, name: 'notes.txt', extension: 'TXT', topicTitle: '工具笔记', topicPath: '/msg?id=102', downloads: 0, downloadLabel: '0 次' },
  { name: 'long-name.zip', extension: 'ZIP', topicPath: '/msg?id=103', accessNotice: '下载条件请看原帖' },
] };
let host: HTMLDivElement, root: Root, props: TreasurePageProps;
const onBack = vi.fn(), onRefresh = vi.fn(), onNavigate = vi.fn(), fetch = vi.fn();
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetch); vi.clearAllMocks();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  props = { data, onBack, onRefresh, onNavigate };
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(next: Partial<TreasurePageProps> = {}) { props = { ...props, ...next }; await act(async () => root.render(createElement(TreasurePage, props))); }
async function click(label: string) {
  const target = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.getAttribute('aria-label') === label || button.textContent === label);
  if (!target) throw Error('Missing button: ' + label);
  await act(async () => target.click());
}
async function search(text: string) {
  const input = host.querySelector<HTMLInputElement>('input[type=search]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); });
}

describe('秘籍排行独立页面', () => {
  it('具名呈现服务端字段，只有查看帖子入口，不发请求或猜下载权限', async () => {
    await render();
    expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(3);
    const cards = host.querySelectorAll('.oo-treasure-card');
    expect(cards[0].textContent).toContain('model-tools.zip'); expect(cards[0].textContent).toContain('下载次数1,234 次'); expect(cards[0].textContent).toContain('下载说明Lv1');
    expect(cards[1].textContent).toContain('下载次数0 次'); expect(cards[2].textContent).toContain('下载次数未提供'); expect(cards[2].textContent).not.toContain('0 次');
    await click('查看帖子：模型工具'); expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=101');
    expect(fetch).not.toHaveBeenCalled(); expect(host.querySelector('a[download]')).toBeNull();
  });

  it('关键词与格式组合筛选，空结果可一次恢复全部条目', async () => {
    await render(); await click('ZIP'); await search('笔记');
    expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(0); expect(host.textContent).toContain('没有匹配的附件');
    await click('清除筛选'); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(3);
    await search('model'); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(1); await click('清空附件搜索'); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(3);
    expect(onRefresh).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  });

  it('加载时禁用刷新但可返回，缺少排行和真实空列表均不展示假条目', async () => {
    await render({ data: undefined, loading: true });
    expect(host.textContent).toContain('正在读取秘籍排行'); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(0);
    await click('刷新秘籍排行'); expect(onRefresh).not.toHaveBeenCalled(); await click('返回'); expect(onBack).toHaveBeenCalledTimes(1);
    await render({ loading: false }); await click('重新读取'); expect(onRefresh).toHaveBeenCalledTimes(1);
    await render({ data: { items: [] } }); expect(host.textContent).toContain('暂时没有可展示的附件'); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(0);
  });

  it('失败可重试并保留上次真实内容，后台数据变更会移除失效格式筛选', async () => {
    await render({ error: '网络连接失败' }); expect(host.querySelector('[role=alert]')?.textContent).toContain('已保留上次取得的排行内容');
    expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(3); await click('重试'); expect(onRefresh).toHaveBeenCalledTimes(1);
    await click('ZIP'); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(2);
    await render({ data: { items: [data.items[1]] }, error: '' }); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(1); expect(host.textContent).toContain('notes.txt');
  });

  it('受控筛选在进入帖子后的卸载重挂中保留，由父级接收变化', async () => {
    const onFiltersChange = vi.fn((next: { query: string; extension: string }) => {
      props = { ...props, filters: next }; root.render(createElement(TreasurePage, props));
    });
    await render({ filters: { query: '', extension: '' }, onFiltersChange });
    await click('ZIP'); await search('model');
    expect(onFiltersChange).toHaveBeenLastCalledWith({ query: 'model', extension: 'ZIP' });
    await click('查看帖子：模型工具');
    await act(async () => root.render(null)); await render();
    expect(host.querySelector<HTMLInputElement>('input[type=search]')?.value).toBe('model');
    expect(Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'ZIP')?.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(1);
    await click('清空附件搜索'); expect(onFiltersChange).toHaveBeenLastCalledWith({ query: '', extension: 'ZIP' });
    expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(2);
  });

  it('本地筛选不跨组件实例缓存，待加载的受控筛选不会提前清空', async () => {
    await render(); await click('ZIP'); await search('model');
    await act(async () => root.render(null)); await render();
    expect(host.querySelector<HTMLInputElement>('input[type=search]')?.value).toBe(''); expect(host.querySelectorAll('.oo-treasure-card')).toHaveLength(3);
    const onFiltersChange = vi.fn();
    await render({ data: undefined, loading: true, filters: { query: 'model', extension: 'ZIP' }, onFiltersChange });
    expect(onFiltersChange).not.toHaveBeenCalled();
  });
});
