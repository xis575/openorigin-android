import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import AvatarStudio from './AvatarStudio';

let root: Root, host: HTMLElement, trigger: HTMLButtonElement;
let img: HTMLImageElement, callback: BlobCallback;
const apply = vi.fn(), cancel = vi.fn(), revoke = vi.fn(), encode = vi.fn(), network = vi.fn();
const ctx = { setTransform: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), clearRect: vi.fn() };
const button = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('.oo-avatar-sheet button'))
  .find(b => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!;
const canvas = () => document.querySelector<HTMLCanvasElement>('.oo-avatar-stage canvas')!;
const sample = (type = 'image/png') => new File(['source'], 'private-photo.png', { type });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', network);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:test'; }
    static revokeObjectURL = revoke;
  });
  vi.stubGlobal('Image', class {
    width = 1024; naturalWidth = 1024; naturalHeight = 512;
    constructor() { img = this as unknown as HTMLImageElement; }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb, type, quality) => {
    callback = cb; encode(type, quality);
  });
  host = document.createElement('main'); trigger = document.createElement('button');
  document.body.append(trigger, host); trigger.focus();
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  trigger.remove(); host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  expect(network).not.toHaveBeenCalled();
});

async function render(file = sample(), disabled = false) {
  await act(async () => root.render(createElement(AvatarStudio, { file, disabled, onApply: apply, onCancel: cancel })));
}
async function load() { await act(async () => { img.onload!(new Event('load')); }); }
async function click(text: string) { await act(async () => button(text).click()); }
async function pointer(type: string, id: number, x: number, y: number) {
  const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'pointerId', { value: id });
  await act(async () => { canvas().dispatchEvent(e); });
}
async function key(el: HTMLElement, value: string, shiftKey = false) {
  await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, shiftKey })); });
}

describe('头像裁剪', () => {
  it('焦点限制在弹层，原生返回只取消裁剪，关闭后恢复入口焦点', async () => {
    await render(); await load();
    expect(document.activeElement).toBe(button('取消'));
    await key(button('取消'), 'Tab', true); expect(document.activeElement).toBe(button('重置'));
    await key(button('重置'), 'Tab'); expect(document.activeElement).toBe(button('取消'));
    const back = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
    await act(async () => { window.dispatchEvent(back); });
    expect(back.defaultPrevented && back.ooHandledByScreen).toBe(true);
    expect(cancel).toHaveBeenCalledOnce(); expect(apply).not.toHaveBeenCalled();
    await act(async () => root.render(null)); expect(document.activeElement).toBe(trigger);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:test');
    expect(window.dispatchEvent(new Event('openorigin:back', { cancelable: true }))).toBe(true);
  });

  it('按实际显示宽度拖动并裁限，旋转与重置都不留空边', async () => {
    await render(); await load();
    vi.spyOn(canvas(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 256, 256));
    await pointer('pointerdown', 1, 100, 100);
    await pointer('pointermove', 1, 125, 180);
    expect(ctx.translate).toHaveBeenLastCalledWith(306, 256);
    await pointer('pointermove', 1, 600, 180);
    expect(ctx.translate).toHaveBeenLastCalledWith(512, 256);
    await pointer('pointercancel', 1, 600, 180);
    await pointer('pointermove', 1, -300, 90); expect(ctx.translate).toHaveBeenLastCalledWith(512, 256);
    await click('旋转');
    expect(ctx.rotate).toHaveBeenLastCalledWith(Math.PI / 2);
    expect(ctx.translate).toHaveBeenLastCalledWith(256, 512);
    await key(canvas(), 'ArrowUp'); expect(ctx.translate).toHaveBeenLastCalledWith(256, 508);
    await click('重置');
    expect(ctx.translate).toHaveBeenLastCalledWith(256, 256);
    expect(ctx.rotate).toHaveBeenLastCalledWith(0);
  });

  it('双指缩放、滑杆与微调按钮同步，最大 350%', async () => {
    await render(); await load();
    vi.spyOn(canvas(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 256, 256));
    await pointer('pointerdown', 1, 128, 128);
    await pointer('pointerdown', 2, 160, 128);
    await pointer('pointermove', 2, 240, 128);
    const slider = document.querySelector<HTMLInputElement>('.oo-avatar-zoom input')!;
    expect(slider.value).toBe('3.5'); expect(button('放大').disabled).toBe(true);
    await pointer('pointerup', 1, 128, 128); await pointer('pointerup', 2, 240, 128);
    await click('缩小'); expect(slider.value).toBe('3.4');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '1.25');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(ctx.scale).toHaveBeenLastCalledWith(1.25, 1.25);
    expect(slider.getAttribute('aria-valuetext')).toBe('125%');
  });

  it.each([['image/jpeg', 'image/jpeg', 'jpg'], ['image/png', 'image/webp', 'webp'], ['image/webp', 'image/png', 'png']])(
    '%s 预览导出 512 像素方图，不修改原文件、重复应用或上传（返回 %s）', async (type, output, suffix) => {
      const input = sample(type); await render(input);
      expect(button('完成').disabled).toBe(true);
      await load();
      const done = button('完成');
      await act(async () => { done.click(); done.click(); });
      expect(canvas().width).toBe(512); expect(canvas().height).toBe(512);
      expect(encode).toHaveBeenCalledExactlyOnceWith(type === 'image/jpeg' ? type : 'image/webp', .9);
      await act(async () => callback(new Blob(['crop'], { type: output })));
      expect(apply).toHaveBeenCalledOnce(); expect(apply.mock.calls[0][0]).toMatchObject({ type: output, name: 'avatar.' + suffix });
      expect(input.name).toBe('private-photo.png'); expect(input.size).toBe(6);
    },
  );

  it('导出失败可重试；换图或已关闭时不应用迟到结果', async () => {
    await render(); await load(); await click('完成');
    await act(async () => callback(null)); expect(document.querySelector('[role="alert"]')!.textContent).toContain('重试');
    await click('完成'); const late = callback;
    await render(); await load(); await click('完成');
    await act(async () => late(new Blob(['wrong']))); expect(apply).not.toHaveBeenCalled();
    await act(async () => root.render(null));
    await act(async () => callback(new Blob(['late']))); expect(apply).not.toHaveBeenCalled();
  });

  it('禁用态不能导出，取消和坏图都会释放本地地址', async () => {
    await render(sample(), true); await load();
    expect(button('完成').disabled).toBe(true); expect(button('旋转').disabled).toBe(true);
    await render();
    await act(async () => { img.onerror!(new Event('error')); });
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('无法读取');
    expect(revoke).toHaveBeenCalledTimes(2);
    await key(button('取消'), 'Escape'); expect(cancel).toHaveBeenCalledOnce();
    expect(encode).not.toHaveBeenCalled();
  });
});
