import { useEffect, useEffectEvent } from 'react';

// Keep a single in-flight GET. A change of screen, identity or online state
// cancels the timer and the request; background failures keep the last frame.
export function useQuietRefresh(
  scope: string | null,
  interval: number,
  refresh: (signal: AbortSignal) => Promise<void>,
) {
  const run = useEffectEvent(refresh);
  useEffect(() => {
    if (scope === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    let delay = interval;
    let timer: number;
    async function tick() {
      if (signal.aborted) return;
      try {
        if (!document.hidden && navigator.onLine !== false) await run(signal);
        delay = interval;
      } catch {
        delay = Math.min(delay * 2, 120_000);
      }
      if (!signal.aborted) timer = window.setTimeout(tick, delay);
    }
    timer = window.setTimeout(tick, delay);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [scope, interval]);
}
