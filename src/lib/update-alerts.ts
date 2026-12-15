import { useCallback, useEffect, useRef, useState } from 'react';

type Status = 'unsupported' | 'off' | 'on' | 'blocked' | 'failed';
type Response = Status | 'asking';
const valid = (value: unknown): value is Response =>
  typeof value === 'string' && ['unsupported', 'off', 'on', 'blocked', 'failed', 'asking'].includes(value);

function read(): Response {
  const bridge = window.OpenOriginAndroid;
  if (!bridge?.getUpdateAlerts || !bridge.setUpdateAlerts || !bridge.openUpdateAlertSettings) return 'unsupported';
  try {
    const status = bridge.getUpdateAlerts();
    return valid(status) ? status : 'failed';
  } catch { return 'failed'; }
}

export function useUpdateAlerts() {
  const [state, setState] = useState<Response>(read);
  const waiting = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const accept = useCallback((value: Response) => {
    window.clearTimeout(timer.current);
    waiting.current = value === 'asking';
    setState(value);
    if (waiting.current) {
      // A permission dialog may outlive this screen. Resolve from native state, never
      // assume the user granted permission and never re-prompt from a timer.
      timer.current = window.setTimeout(() => {
        const result = read();
        waiting.current = false;
        setState(result === 'asking' ? 'failed' : result);
      }, 30000);
    }
  }, []);
  useEffect(() => {
    const sync = () => accept(read());
    const receive = (event: Event) => {
      const status = (event as CustomEvent<unknown>).detail;
      if (valid(status)) accept(status);
    };
    window.addEventListener('openorigin:update-alerts', receive);
    window.addEventListener('openorigin:resume', sync);
    sync();
    return () => {
      window.removeEventListener('openorigin:update-alerts', receive);
      window.removeEventListener('openorigin:resume', sync);
      window.clearTimeout(timer.current);
    };
  }, [accept]);
  const toggle = () => {
    if (waiting.current || state === 'unsupported' || state === 'asking') return;
    const bridge = window.OpenOriginAndroid;
    if (!bridge?.setUpdateAlerts) return accept('unsupported');
    accept('asking');
    try { bridge.setUpdateAlerts(state !== 'on' && state !== 'blocked'); }
    catch { accept('failed'); }
  };
  const openSettings = () => {
    if (state !== 'blocked' || waiting.current) return;
    try { window.OpenOriginAndroid?.openUpdateAlertSettings?.(); }
    catch { accept('failed'); }
  };
  const status: Status = state === 'asking' ? 'off' : state;
  return { status, busy: state === 'asking', toggle, openSettings };
}
