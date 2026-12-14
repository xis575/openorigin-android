import { useLayoutEffect, type RefObject } from 'react';

// Stop the browser's native zoom, not React pointer events used to transform a photo.
// Only install a blocking move listener for the duration of a multi-finger gesture.
export function guardPageZoom(doc: Document) {
  const capture = { capture: true, passive: false };
  function guard(e: TouchEvent) {
    if (e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    if (e.type === 'touchstart') doc.addEventListener('touchmove', guard, capture);
  }
  function end(e: TouchEvent) {
    if (e.touches.length < 2) doc.removeEventListener('touchmove', guard, true);
  }
  doc.addEventListener('touchstart', guard, capture);
  doc.addEventListener('touchend', end, true);
  doc.addEventListener('touchcancel', end, true);
  return () => {
    doc.removeEventListener('touchstart', guard, true);
    doc.removeEventListener('touchmove', guard, true);
    doc.removeEventListener('touchend', end, true);
    doc.removeEventListener('touchcancel', end, true);
  };
}

// Only the picture area qualifies, not the dialog header, controls, or inline thumbnails.
export function useMediaSurface(ref: RefObject<HTMLElement | null>, enabled = true) {
  useLayoutEffect(() => {
    const surface = ref.current;
    const bridge = window.OpenOriginAndroid;
    if (!enabled || !surface || !bridge?.setMediaSurface) return;
    const clear = () => bridge.setMediaSurface!(0, 0, 0, 0);
    const dialog = surface.closest('dialog');
    const report = () => {
      const { innerWidth: w, innerHeight: h } = window;
      if (!surface.isConnected || !dialog?.open || !w || !h || document.hidden) return clear();
      const box = surface.getBoundingClientRect();
      bridge.setMediaSurface!(Math.max(0, box.left / w), Math.max(0, box.top / h),
        Math.min(1, box.right / w), Math.min(1, box.bottom / h));
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(report);
    observer?.observe(surface);
    // A reader dialog is shown after mounting. The avatar sheet also animates into position.
    const frame = requestAnimationFrame(report);
    dialog?.addEventListener('animationend', report);
    dialog?.addEventListener('scroll', report, true);
    dialog?.addEventListener('close', clear);
    window.addEventListener('resize', report);
    window.addEventListener('openorigin:resume', report);
    document.addEventListener('visibilitychange', report);
    report();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      dialog?.removeEventListener('animationend', report);
      dialog?.removeEventListener('scroll', report, true);
      dialog?.removeEventListener('close', clear);
      window.removeEventListener('resize', report);
      window.removeEventListener('openorigin:resume', report);
      document.removeEventListener('visibilitychange', report);
      clear();
    };
  }, [ref, enabled]);
}
