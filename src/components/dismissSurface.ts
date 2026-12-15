import type { RefObject } from 'react';

/** Exit only on explicit dismissal, never delay submission or navigation.
 * The parent may already have replaced the layer when the animation ends. */
export function dismissSurface(ref: RefObject<HTMLElement | null>, close: () => void) {
  const layer = ref.current;
  if (!layer?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    close();
    return;
  }
  if (layer.hasAttribute('data-leaving')) return;
  layer.setAttribute('data-leaving', '');
  const sheet = layer.querySelector(':scope > section');
  const style = getComputedStyle(layer);
  const timing = { duration: 175, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' } as const;
  // Fade the whole overlay, but only move the sheet, not its full-screen scrim.
  const exit = layer.animate([
    { opacity: style.opacity, transform: style.transform },
    { opacity: 0, transform: sheet ? 'none' : 'translateX(100%)' },
  ], timing);
  sheet?.animate?.([{ transform: getComputedStyle(sheet).transform }, { transform: 'translateY(100%)' }], timing);
  exit.onfinish = exit.oncancel = () => {
    if (ref.current === layer) close();
  };
}
