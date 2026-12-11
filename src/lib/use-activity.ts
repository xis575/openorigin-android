import { useEffect, useRef } from 'react';
import { createActivityTracker } from './activity';

export function useForumActivity(identity?: string): void {
  const currentReading = useRef<{ topicId: string | null; visible: boolean }>({ topicId: null, visible: false });
  const currentTracker = useRef<ReturnType<typeof createActivityTracker> | null>(null);
  useEffect(() => {
    const reading = (event: Event) => {
      const detail = (event as CustomEvent<{ topicId?: string | null; visible?: boolean }>).detail;
      currentReading.current = { topicId: detail?.topicId || null, visible: detail?.visible === true };
      currentTracker.current?.setReading(currentReading.current.topicId, currentReading.current.visible);
    };
    window.addEventListener('openorigin:reading', reading);
    return () => window.removeEventListener('openorigin:reading', reading);
  }, []);
  useEffect(() => {
    if (!identity) return;
    let lastBalance: number | undefined;
    const tracker = createActivityTracker({ onState: state => {
      if (state.ob_balance !== undefined && state.ob_balance !== lastBalance) {
        lastBalance = state.ob_balance;
        window.dispatchEvent(new CustomEvent('openorigin:wallet-updated', { detail: { balance: state.ob_balance } }));
      }
    } });
    currentTracker.current = tracker;
    tracker.setNativeActive((window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive !== false);
    tracker.setReading(currentReading.current.topicId, currentReading.current.visible);
    void tracker.start();
    return () => { if (currentTracker.current === tracker) currentTracker.current = null; tracker.destroy(); };
  }, [identity]);
}
