import { useRef, type PointerEvent, type ReactNode } from 'react';

interface Drag {
  pointer: number;
  y: number;
  sheet: HTMLElement;
  distance: number;
}

/** Only the title strip is draggable: scrolling the content, copying links,
 * editing a draft, and tapping the close button remain native interactions. */
export function SheetHeader({ children, onDismiss, disabled }: {
  children: ReactNode; onDismiss: () => void; disabled?: boolean;
}) {
  const drag = useRef<Drag | null>(null);
  function begin(event: PointerEvent<HTMLElement>) {
    if (disabled || drag.current || !event.isPrimary || event.button !== 0) return;
    if ((event.target as Element).closest('button, a, input, textarea')) return;
    const header = event.currentTarget;
    const sheet = header.closest<HTMLElement>('dialog') ?? header.parentElement;
    if (!sheet || sheet.closest('[data-leaving]') || sheet.scrollTop > 0) return;
    header.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, y: event.clientY, sheet, distance: 0 };
  }
  function move(event: PointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    state.distance = Math.max(0, event.clientY - state.y);
    state.sheet.style.transform = 'translateY(' + state.distance + 'px)';
  }
  function finish(event: PointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    drag.current = null;
    const { sheet, distance } = state;
    const dismiss = !disabled && event.type === 'pointerup' && distance >= Math.min(84, sheet.offsetHeight * .3);
    if (dismiss) onDismiss();
    const start = sheet.style.transform;
    sheet.style.removeProperty('transform');
    if (!distance || sheet.closest('[data-leaving]') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    sheet.animate?.([{ transform: start }, { transform: 'none' }], { duration: 175, easing: 'cubic-bezier(.2,0,0,1)' });
  }
  return <header className="oo-sheet-grip" onPointerDown={begin} onPointerMove={move}
    onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>{children}</header>;
}
