import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScreenRecovery from './ScreenRecovery';

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host, { onCaughtError: () => undefined });
});
afterEach(async () => {
  await act(async () => root.unmount());
  delete window.OpenOriginAndroid;
  host.remove(); vi.unstubAllGlobals(); history.replaceState({}, '', '#home');
});
function Broken(): never { throw new Error('internal-fixture-detail'); }

describe('界面恢复边界', () => {
  it('出错仅替换当前页面，保留背景草稿，错误详情不进入提示，重试成功后恢复', async () => {
    const back = vi.fn();
    let ready = false;
    function Screen() { return ready ? createElement('p', null, '已恢复') : createElement(Broken); }
    await act(async () => root.render(createElement('main', {},
      createElement('input', { defaultValue: '草稿' }),
      createElement(ScreenRecovery, { onBack: back, children: createElement(Screen) }))));
    const input = host.querySelector('input');
    expect(host.textContent).not.toContain('internal-fixture-detail');
    expect(host.textContent).toContain('UI-02');
    expect(back).not.toHaveBeenCalled();
    ready = true;
    await act(async () => host.querySelector('button')!.click());
    expect(host.textContent).toBe('已恢复');
    expect(host.querySelector('input')).toBe(input);
    expect(input?.value).toBe('草稿');
  });

  it('持续失败仍能返回，一次点击只返回一次', async () => {
    const back = vi.fn();
    await act(async () => root.render(createElement(ScreenRecovery, { onBack: back, children: createElement(Broken) })));
    await act(async () => host.querySelector('button')!.click());
    await act(async () => host.querySelectorAll('button')[1].click());
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('启动失败可手动回到首页，清除异常路由但不清本机数据', async () => {
    history.replaceState({ ooReader: '/msg?id=1' }, '', '#post/1');
    localStorage.setItem('oo_recovery_fixture', 'keep');
    const ready = vi.fn();
    window.OpenOriginAndroid = { ready } as unknown as Window['OpenOriginAndroid'];
    function App() { return history.state?.ooReader ? createElement(Broken) : createElement('p', {}, '首页'); }
    await act(async () => root.render(createElement(ScreenRecovery, { children: createElement(App) })));
    expect(ready).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('UI-01');
    await act(async () => host.querySelectorAll('button')[1].click());
    expect(location.hash).toBe('#home');
    expect(host.textContent).toBe('首页');
    expect(localStorage.getItem('oo_recovery_fixture')).toBe('keep');
    localStorage.removeItem('oo_recovery_fixture');
  });
});
