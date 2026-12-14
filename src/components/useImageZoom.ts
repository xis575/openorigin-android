import { useMediaSurface } from '../lib/page-gestures';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

type Point = { x: number; y: number };
type View = Point & { scale: number };
type Pinch = { view: View; center: Point; distance: number };
const initial: View = { scale: 1, x: 0, y: 0 };

function pair(a: Point, b: Point) {
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

// Use the actual object-fit: contain rectangle, not the letterboxed <img> box.
function bounds(button: HTMLButtonElement) {
  const box = button.getBoundingClientRect();
  const image = button.querySelector('img');
  const width = image?.naturalWidth || box.width || 1;
  const height = image?.naturalHeight || box.height || 1;
  const fit = Math.min(box.width / width, box.height / height);
  const limit = (offset: number, max: number) => Math.sign(offset) * Math.min(Math.abs(offset), Math.max(0, max));
  return {
    point: (e: Point) => ({ x: e.x - box.left - box.width / 2, y: e.y - box.top - box.height / 2 }),
    clamp: (scale: number, x: number, y: number): View => scale <= 1 ? initial : {
      scale, x: limit(x, (width * fit * scale - box.width) / 2), y: limit(y, (height * fit * scale - box.height) / 2),
    },
  };
}

// Scoped to a single slide. Neither the scroll container nor the page is transformed.
export function useImageZoom(onSwipe: (step: -1 | 1) => void) {
  const [view, setView] = useState(initial);
  const stage = useRef<HTMLButtonElement>(null);
  useMediaSurface(stage);
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<Point | null>(null);
  const pinch = useRef<Pinch | null>(null);
  const blockClick = useRef(false);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !stage.current) return;
    const observer = new ResizeObserver(() => {
      if (!stage.current) return;
      const { clamp } = bounds(stage.current);
      setView(old => clamp(old.scale, old.x, old.y));
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  function down(e: PointerEvent<HTMLButtonElement>) {
    const points = pointers.current;
    if (e.button > 0 || points.size >= 2) return;
    const point = { x: e.clientX, y: e.clientY };
    points.set(e.pointerId, point);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* Implicit touch capture on older WebViews. */ }
    if (points.size === 1) {
      start.current = point;
      blockClick.current = false;
    } else {
      // Even if a finger is lifted early, never turn this pinch into a swipe or tap.
      start.current = null;
      blockClick.current = true;
      const [a, b] = points.values();
      pinch.current = { view, ...pair(a, b) };
    }
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const points = pointers.current, before = points.get(e.pointerId);
    if (!before) return;
    const after = { x: e.clientX, y: e.clientY };
    points.set(e.pointerId, after);
    if (start.current && Math.hypot(after.x - start.current.x, after.y - start.current.y) >= 8) blockClick.current = true;
    const origin = pinch.current;
    if (!origin) {
      if (!blockClick.current) return;
      const { clamp } = bounds(e.currentTarget);
      setView(old => clamp(old.scale, old.x + after.x - before.x, old.y + after.y - before.y));
      return;
    }
    const [a, b] = points.values();
    const current = pair(a, b);
    const { point, clamp } = bounds(e.currentTarget);
    const from = point(origin.center), to = point(current.center);
    const scale = Math.min(4, Math.max(1, origin.view.scale * current.distance / origin.distance));
    const ratio = scale / origin.view.scale;
    setView(clamp(scale, to.x + (origin.view.x - from.x) * ratio, to.y + (origin.view.y - from.y) * ratio));
  }

  function end(e: PointerEvent<HTMLButtonElement>) {
    if (!pointers.current.delete(e.pointerId)) return;
    pinch.current = null;
    const origin = start.current;
    start.current = null;
    if (e.type !== 'pointerup') { blockClick.current = true; return; }
    if (!origin) return;
    const x = e.clientX - origin.x, y = e.clientY - origin.y;
    if (Math.hypot(x, y) >= 8) blockClick.current = true;
    if (view.scale === 1 && Math.abs(x) > Math.max(52, Math.abs(y) * 1.5)) onSwipe(x > 0 ? -1 : 1);
  }

  function toggle(e: MouseEvent<HTMLButtonElement>) {
    // A keyboard/accessibility click has detail 0 and no pointerdown.
    if (blockClick.current && e.detail !== 0) return;
    if (view.scale > 1) { setView(initial); return; }
    const { point, clamp } = bounds(e.currentTarget);
    const focus = e.detail ? point({ x: e.clientX, y: e.clientY }) : initial;
    setView(clamp(2, -focus.x, -focus.y));
  }

  return {
    zoomed: view.scale > 1,
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
    bindings: { ref: stage, onPointerDown: down, onPointerMove: move, onPointerUp: end,
      onPointerCancel: end, onLostPointerCapture: end, onClick: toggle },
  };
}
