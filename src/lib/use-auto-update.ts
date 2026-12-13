import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_INFO } from './app-info';
import { checkForAppUpdate, type AppUpdateResult } from './app-update';

const PREFERENCE = 'oo_auto_update';
const NEXT_CHECK = 'oo_auto_update_due_' + APP_INFO.version;
const SUCCESS_DELAY = 12 * 60 * 60 * 1000;
const RETRY_DELAY = 30 * 60 * 1000;
const MAX_DELAY = 24 * 60 * 60 * 1000;
function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function store(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Use in-memory state if storage is unavailable. */ }
}

interface CheckedRelease { result: AppUpdateResult; installed: string; checkedAt: string }

// Only the preference and next check time survive a restart. Never load an APK
// address, checksum or release text from local storage.
export function useAutoUpdate(active: boolean) {
  const supported = APP_INFO.packageId === 'link.openorigin.app' &&
    Boolean(window.OpenOriginAndroid?.getAppUpdateState && window.OpenOriginAndroid?.downloadAppUpdate);
  const [enabled, setEnabled] = useState(() => read(PREFERENCE) !== 'off');
  const [latest, setLatest] = useState<CheckedRelease | null>(null);
  const [dismissed, setDismissed] = useState('');
  const due = useRef<number | null>(null);
  const defer = useCallback((delay: number) => {
    due.current = Date.now() + delay;
    store(NEXT_CHECK, String(due.current));
  }, []);
  const remember = useCallback((checked: CheckedRelease) => {
    setLatest(checked);
    defer(SUCCESS_DELAY);
  }, [defer]);
  const invalidate = useCallback(() => setLatest(null), []);

  useEffect(() => {
    if (!active || !enabled || !supported) return;
    const remaining = (due.current ?? Number(read(NEXT_CHECK))) - Date.now();
    if (remaining > 0 && remaining <= MAX_DELAY) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (document.hidden || navigator.onLine === false) return;
      try {
        const result = await checkForAppUpdate(controller.signal);
        if (!controller.signal.aborted) remember({ result, installed: APP_INFO.version, checkedAt: new Date().toLocaleString('zh-CN') });
      } catch (error) {
        if (controller.signal.aborted) return;
        const retry = error && typeof error === 'object' && 'retryAfter' in error ? error.retryAfter : undefined;
        const retryMs = typeof retry === 'number' && Number.isFinite(retry) ? retry * 1000 : 0;
        defer(Math.min(MAX_DELAY, Math.max(RETRY_DELAY, retryMs)));
      }
    }, 3000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [active, supported, enabled, remember, defer]);

  const version = latest?.result.status === 'update' ? latest.result.release?.version : undefined;
  return {
    supported, enabled, latest, invalidate,
    notice: supported && enabled && version !== dismissed ? version : undefined,
    dismiss() { setDismissed(version || ''); },
    toggle() {
      const next = !enabled;
      store(PREFERENCE, next ? 'on' : 'off');
      setEnabled(next);
    },
    manual(checked: CheckedRelease) {
      remember(checked);
      setDismissed(checked.result.release?.version || '');
    },
  };
}
export type AutoUpdate = ReturnType<typeof useAutoUpdate>;
