import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageViewer } from './ReaderTools';

const images = ['https://media.openorigin.link/first.jpg', 'https://media.openorigin.link/second.jpg'];
const close = vi.fn();
const mediaBounds = vi.fn();
let firstFrame: FrameRequestCallback | undefined;
let host: HTMLElement;
let root: Root;
const image = () => host.querySelector<HTMLImageElement>('.oo-gallery-view img')!;
const stage = () => host.querySelector<HTMLButtonElement>('.oo-gallery-view button')!;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('OpenOriginAndroid', { setMediaSurface: mediaBounds });
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal('innerWidth', 320);
  vi.stubGlobal('innerHeight', 800);
  firstFrame = undefined;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { firstFrame = fn; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { firstFrame = undefined; });
  host = document.createElement('main');
  document.body.append(host);
  root = createRoot(host);
  await act(() => root.render(createElement(ImageViewer, { gallery: { images, initial: 0 }, close })));
  vi.spyOn(stage(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 320, 600));
  Object.defineProperties(image(), { naturalWidth: { value: 640 }, naturalHeight: { value: 320 } });
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function pointer(type: string, id: number, x: number, y = 340) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, detail: 1 });
  Object.defineProperty(event, 'pointerId', { value: id });
  await act(() => { stage().dispatchEvent(event); });
}
async function pinch() {
  await pointer('pointerdown', 1, 140);
  await pointer('pointerdown', 2, 180);
  await pointer('pointermove', 1, 120);
  await pointer('pointermove', 2, 200);
}

describe('大图手势只作用于预览图片', () => {
  it('没有尺寸观察器时，首帧即可登记大图区域，退出后立即清除', async () => {
    expect(host.querySelector('dialog')?.open).toBe(true);
    firstFrame?.(16);
    expect(mediaBounds).toHaveBeenLastCalledWith(0, 0.05, 1, 0.8);
    await act(() => root.render(null));
    expect(mediaBounds).toHaveBeenLastCalledWith(0, 0, 0, 0);
  });
  it('双指缩放不改变按钮尺寸，抬指后继续拖动；限制实际图片边界且不触发换图或误点', async () => {
    await pinch();
    expect(image().style.transform).toContain('scale(2)');
    expect(stage().style.transform).toBe('');
    expect(stage().getAttribute('aria-label')).toBe('缩小图片');
    await pointer('pointerup', 1, 120);
    await pointer('pointermove', 2, -300, 700);
    // A 2:1 image at 2x is 640x320 in the 320x600 stage, so vertical drag must not move it.
    expect(image().style.transform).toContain('translate(-160px, 0px)');
    await pointer('pointerup', 2, -300, 700);
    await pointer('click', 1, 50);
    expect(image().style.transform).toContain('scale(2)');
    expect(image().src).toBe(images[0]);
    await pointer('pointerdown', 3, 90);
    await pointer('pointerup', 3, 90);
    await pointer('click', 3, 90);
    expect(stage().getAttribute('aria-label')).toBe('放大图片');
  });
  it('手势焦点保持在同一像素，最大四倍、最小一倍，缩回后双指抬起不触发滑动换图', async () => {
    await pointer('pointerdown', 1, 200);
    await pointer('pointerdown', 2, 240);
    await pointer('pointermove', 2, 280);
    expect(image().style.transform).toBe('translate(-40px, 0px) scale(2)');
    await pointer('pointermove', 2, 600);
    expect(image().style.transform).toContain('scale(4)');
    await pointer('pointermove', 2, 210);
    expect(stage().getAttribute('aria-label')).toBe('放大图片');
    await pointer('pointerup', 2, 210);
    await pointer('pointerup', 1, 90);
    expect(image().src).toBe(images[0]);
  });
  it('取消或丢失捕获不会触发滑动，单指横滑仍能切图，键盘切图可重置比例', async () => {
    for (const type of ['pointercancel', 'lostpointercapture']) {
      await pointer('pointerdown', 1, 230);
      await pointer(type, 1, 140);
      await pointer('pointerup', 1, 100);
      expect(image().src).toBe(images[0]);
    }
    await pointer('pointerdown', 1, 240);
    await pointer('pointerup', 1, 150);
    expect(image().src).toBe(images[1]);
    await act(() => stage().click());
    expect(stage().getAttribute('aria-label')).toBe('缩小图片');
    await act(() => { stage().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    expect(image().src).toBe(images[0]);
    expect(stage().getAttribute('aria-label')).toBe('放大图片');
    await act(() => host.querySelector<HTMLButtonElement>('[aria-label="关闭图片"]')!.click());
    expect(close).toHaveBeenCalledOnce();
  });
  it('放大图片时拖动不切图，错误重试不会保留上次的手势', async () => {
    await act(() => stage().click());
    await pointer('pointerdown', 1, 240);
    await pointer('pointermove', 1, 140);
    await pointer('pointerup', 1, 140);
    expect(image().src).toBe(images[0]);
    expect(image().style.transform).toContain('translate(-100px, 0px)');
    await act(() => { image().dispatchEvent(new Event('error')); });
    expect(stage().textContent).toContain('重试');
    await act(() => stage().click());
    expect(stage().getAttribute('aria-label')).toBe('放大图片');
  });
});
