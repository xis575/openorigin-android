import { useMediaSurface } from '../lib/page-gestures';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, Minus, Plus, RotateCcw, RotateCw } from 'lucide-react';
import { useUiText } from '../lib/ui-language';
import './AvatarStudio.css';

interface Props {
  file: File;
  onCancel: () => void;
  onApply: (file: File) => void;
  disabled?: boolean;
}

const SIZE = 512;
const initial = { x: 0, y: 0, turns: 0, zoom: 1 };
type View = typeof initial;
type Point = Pick<View, 'x' | 'y'>;

// Use output pixels throughout, even if Android resizes the sheet mid-edit.
function fit(img: HTMLImageElement, view: View): View {
  const { naturalWidth: w, naturalHeight: h } = img;
  const scale = SIZE / Math.min(w, h) * view.zoom;
  const bound = (n: number, edge: number) => {
    const limit = Math.max(0, (edge * scale - SIZE) / 2);
    return Math.max(-limit, Math.min(limit, n));
  };
  return { ...view, x: bound(view.x, view.turns % 2 ? h : w), y: bound(view.y, view.turns % 2 ? w : h) };
}

function zoomAt(old: View, next: number, pivot: Point = initial): View {
  const zoom = Math.min(3.5, Math.max(1, next));
  return { ...old, zoom, x: pivot.x + (old.x - pivot.x) * zoom / old.zoom, y: pivot.y + (old.y - pivot.y) * zoom / old.zoom };
}

export default function AvatarStudio({ file, onCancel, onApply, disabled = false }: Props) {
  const { t } = useUiText();
  const title = useId(), hint = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const points = useRef(new Map<number, Point>());
  const exporting = useRef<symbol | null>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = disabled || busy || !image;
  useMediaSurface(canvas, !locked);

  useLayoutEffect(() => {
    const sheet = dialog.current!;
    const previous = document.activeElement;
    if (typeof sheet.showModal === 'function') sheet.showModal();
    else sheet.open = true;
    sheet.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      sheet.close?.();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    const back = (event: Event) => {
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener('openorigin:back', back, true);
    return () => window.removeEventListener('openorigin:back', back, true);
  }, [onCancel]);

  useLayoutEffect(() => {
    points.current.clear();
    exporting.current = null;
    setBusy(false); setView(initial); setImage(undefined); setError('');
    const img = new Image();
    let url = '';
    const release = () => { if (url) URL.revokeObjectURL(url); url = ''; };
    const failed = () => { release(); setError('无法读取图片，请重新选择 JPG、PNG 或 WebP 图片。'); };
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) return failed();
      release(); setImage(img);
    };
    img.onerror = failed;
    try {
      if (file.type && !/^image\/(jpeg|png|webp|gif|avif|heic|heif|bmp)$/i.test(file.type)) failed();
      else { url = URL.createObjectURL(file); img.src = url; }
    } catch { failed(); }
    return () => { img.onload = img.onerror = null; release(); };
  }, [file]);

  useLayoutEffect(() => {
    if (!image) return;
    try {
      const ctx = canvas.current!.getContext('2d');
      if (!ctx) throw new Error();
      const scale = SIZE / Math.min(image.naturalWidth, image.naturalHeight) * view.zoom;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(SIZE / 2 + view.x, SIZE / 2 + view.y);
      ctx.rotate(view.turns * Math.PI / 2);
      ctx.scale(scale, scale);
      ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
    } catch {
      setImage(undefined);
      setError('无法显示图片，请重新选择较小的图片。');
    }
  }, [image, view]);

  function update(change: (old: View) => View) {
    if (image && !locked) setView(old => fit(image, change(old)));
  }

  function point(e: PointerEvent<HTMLCanvasElement>): Point {
    const box = e.currentTarget.getBoundingClientRect();
    const unit = SIZE / Math.max(1, box.width);
    return { x: (e.clientX - box.left) * unit - SIZE / 2, y: (e.clientY - box.top) * unit - SIZE / 2 };
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (locked || e.button !== 0 || points.current.size >= 2) return;
    points.current.set(e.pointerId, point(e));
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* Some WebViews only support implicit touch capture. */ }
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const from = points.current.get(e.pointerId);
    if (!from || locked) return;
    const to = point(e);
    points.current.set(e.pointerId, to);
    const anchor = [...points.current.values()].find(p => p !== to);
    update(old => {
      if (!anchor) return { ...old, x: old.x + to.x - from.x, y: old.y + to.y - from.y };
      const distance = (p: Point) => Math.max(1, Math.hypot(p.x - anchor.x, p.y - anchor.y));
      return zoomAt(old, old.zoom * distance(to) / distance(from), anchor);
    });
  }
  function end(e: PointerEvent<HTMLCanvasElement>) { points.current.delete(e.pointerId); }

  function key(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); return; }
    if (e.key === 'Tab') {
      // The first and last focusable controls in this sheet are always buttons.
      const items = [...e.currentTarget.querySelectorAll('button')].filter(b => !b.disabled);
      if (items.length && e.target === (e.shiftKey ? items[0] : items[items.length - 1])) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    }
    if (e.target !== canvas.current || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
    e.preventDefault();
    const step = e.shiftKey ? 24 : 4;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    update(old => ({ ...old, x: old.x + dx, y: old.y + dy }));
  }

  function complete() {
    const surface = canvas.current;
    if (locked || exporting.current || !surface) return;
    const task = Symbol('avatar');
    exporting.current = task;
    setBusy(true); setError('');
    const mime = /image\/(png|webp)/i.test(file.type) ? 'image/webp' : 'image/jpeg';
    const fail = () => { setBusy(false); exporting.current = null; setError('裁剪失败，请重试或换一张图片。'); };
    // The circular mask is a CSS overlay. Encode the same unmasked square shown underneath.
    try {
      surface.toBlob(blob => {
        if (surface !== canvas.current || exporting.current !== task) return;
        if (!blob?.size) return fail();
        const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
        let cropped: File;
        try { cropped = new File([blob], 'avatar.' + ext, { type: blob.type || mime }); }
        catch { return fail(); }
        exporting.current = null; setBusy(false); onApply(cropped);
      }, mime, 0.9);
    } catch { fail(); }
  }

  return createPortal(<dialog ref={dialog} className="oo-avatar-studio" role="dialog" aria-modal="true"
    aria-labelledby={title} aria-describedby={hint} onKeyDown={key}
    onCancel={e => { e.preventDefault(); onCancel(); }}
    onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onCancel(); }}>
    <section className="oo-avatar-sheet">
      <header>
        <button type="button" onClick={onCancel}>{t('取消')}</button>
        <h2 id={title}>{t('裁剪头像')}</h2>
        <button type="button" className="oo-avatar-done" disabled={locked} onClick={complete}>
          <Check aria-hidden="true" size={17}/>{t(busy ? '处理中…' : '完成')}
        </button>
      </header>
      <div className="oo-avatar-stage">
        <canvas ref={canvas} width={SIZE} height={SIZE} role="img" tabIndex={locked ? -1 : 0}
          aria-label={t('头像预览，可拖动或用方向键调整位置')} hidden={!image}
          onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} />
        {!image && !error && <span role="status">{t('正在读取图片…')}</span>}
        {image && <div className="oo-avatar-mask" aria-hidden="true" />}
      </div>
      {error && <p role="alert">{t(error)}</p>}
      <div className="oo-avatar-zoom">
        <button type="button" aria-label={t('缩小')} disabled={locked || view.zoom <= 1} onClick={() => update(old => zoomAt(old, old.zoom - 0.1))}><Minus size={20}/></button>
        <input type="range" aria-label={t('缩放头像')} min="1" max="3.5" step="0.01" value={view.zoom}
          aria-valuetext={Math.round(view.zoom * 100) + '%'} disabled={locked} onChange={e => { const z = e.currentTarget.valueAsNumber; update(old => zoomAt(old, z)); }} />
        <button type="button" aria-label={t('放大')} disabled={locked || view.zoom >= 3.5} onClick={() => update(old => zoomAt(old, old.zoom + 0.1))}><Plus size={20}/></button>
        <span>{Math.round(view.zoom * 100)}%</span>
      </div>
      <div className="oo-avatar-tools">
        <button type="button" disabled={locked} onClick={() => update(old => ({ ...old, x: -old.y, y: old.x, turns: (old.turns + 1) % 4 }))}>
          <RotateCw aria-hidden="true" size={18}/>{t('旋转')} 90°
        </button>
        <button type="button" disabled={locked} onClick={() => setView(initial)}><RotateCcw aria-hidden="true" size={18}/>{t('重置')}</button>
      </div>
      <p id={hint}>{t('拖动调整位置，双指缩放。完成后请再点击上传头像。')}</p>
    </section>
  </dialog>, document.body);
}
