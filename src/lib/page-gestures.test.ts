import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardPageZoom, useMediaSurface } from './page-gestures';

describe('普通页面双指外扩', () => {
  let remove: () => void;
  const target = document.createElement('button');
  beforeEach(() => {
    document.body.append(target);
    remove = guardPageZoom(document);
  });
  afterEach(() => { remove(); target.remove(); });

  function touch(type: string, ...xs: number[]) {
    const e = new Event(type, { cancelable: true, bubbles: true });
    Object.defineProperty(e, 'touches', { value: xs.map(clientX => ({ clientX, clientY: 240 })) });
    target.dispatchEvent(e);
    return e.defaultPrevented;
  }

  it('第二指落下即取消默认动作，向外张开、向内合拢都不缩放页面', () => {
    expect(touch('touchstart', 180)).toBe(false);
    expect(touch('touchstart', 180, 220)).toBe(true);
    expect(touch('touchmove', 120, 280)).toBe(true);
    expect(touch('touchmove', 10, 390)).toBe(true);
    expect(touch('touchmove', 190, 210)).toBe(true);
    expect(touch('touchend', 190)).toBe(false);
    expect(touch('touchmove', 160)).toBe(false);
  });

  it('保留事件传播和下一次单指滚动，取消或卸载后不残留监听', () => {
    const listener = vi.fn();
    target.addEventListener('touchstart', listener, { once: true });
    expect(touch('touchstart', 160, 240)).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    touch('touchcancel');
    expect(touch('touchmove', 100, 300)).toBe(false);
    expect(touch('touchstart', 60)).toBe(false);
    expect(touch('touchmove', 100)).toBe(false);
    expect(touch('touchstart', 120, 280)).toBe(true);
    remove();
    expect(touch('touchmove', 20, 380)).toBe(false);
    expect(touch('touchstart', 160, 240)).toBe(false);
  });
});

function Surface({ enabled = true, open = true }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useMediaSurface(ref, enabled);
  return createElement('dialog', { open }, createElement('canvas', { ref }));
}

describe('媒体手势范围', () => {
  let host: HTMLElement;
  let root: Root;
  const report = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('OpenOriginAndroid', { setMediaSurface: report });
    vi.stubGlobal('innerWidth', 400);
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(-10, 80, 440, 640));
    host = document.createElement('main');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('只上报已打开弹窗中的可见范围；旋转、恢复、关闭时更新', async () => {
    await act(() => root.render(createElement(Surface, { open: false })));
    expect(report).toHaveBeenLastCalledWith(0, 0, 0, 0);
    const dialog = host.querySelector('dialog')!;
    dialog.open = true;
    window.dispatchEvent(new Event('openorigin:resume'));
    expect(report).toHaveBeenLastCalledWith(0, 0.1, 1, 0.9);
    vi.stubGlobal('innerHeight', 400);
    window.dispatchEvent(new Event('resize'));
    expect(report).toHaveBeenLastCalledWith(0, 0.2, 1, 1);
    dialog.open = false;
    dialog.dispatchEvent(new Event('close'));
    expect(report).toHaveBeenLastCalledWith(0, 0, 0, 0);
  });

  it('禁用裁剪或退出预览时撤销权限，后续页面不能复用', async () => {
    await act(() => root.render(createElement(Surface)));
    expect(report).toHaveBeenLastCalledWith(0, 0.1, 1, 0.9);
    await act(() => root.render(createElement(Surface, { enabled: false })));
    expect(report).toHaveBeenLastCalledWith(0, 0, 0, 0);
    await act(() => root.render(createElement(Surface)));
    await act(() => root.render(null));
    expect(report).toHaveBeenLastCalledWith(0, 0, 0, 0);
    report.mockClear();
    window.dispatchEvent(new Event('openorigin:resume'));
    window.dispatchEvent(new Event('resize'));
    expect(report).not.toHaveBeenCalled();
  });
});
