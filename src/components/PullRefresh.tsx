import { useRef, useState, type TouchEvent } from 'react';
import { ArrowDown, LoaderCircle } from 'lucide-react';
import { useUiText } from '../lib/ui-language';

interface PullOptions {
  enabled: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

// The actual scroll surface owns the gesture. Never change its content height.
export function usePullRefresh({ enabled, refreshing, onRefresh }: PullOptions) {
  const { t } = useUiText();
  const start = useRef<{ x: number; y: number; distance: number } | null>(null);
  const [distance, setDistance] = useState(0);
  function reset() {
    start.current = null;
    setDistance(0);
  }
  function onTouchStart(event: TouchEvent<HTMLElement>) {
    reset();
    if (!enabled || refreshing || event.touches.length !== 1 || event.currentTarget.scrollTop > 0) return;
    if ((event.target as Element).closest('input,textarea,select,[contenteditable=true],[role=slider]')) return;
    const touch = event.touches[0];
    start.current = { x: touch.clientX, y: touch.clientY, distance: 0 };
  }
  function onTouchMove(event: TouchEvent<HTMLElement>) {
    const origin = start.current;
    if (!origin) return;
    if (event.touches.length !== 1 || event.currentTarget.scrollTop > 0) return reset();
    const touch = event.touches[0];
    const dx = Math.abs(touch.clientX - origin.x), dy = touch.clientY - origin.y;
    if (dy < -6 || (dx > 8 && dx > dy)) return reset();
    origin.distance = Math.max(0, Math.min(90, dy * 0.45));
    setDistance(origin.distance);
  }
  function onTouchEnd() {
    const commit = enabled && !refreshing && (start.current?.distance ?? 0) >= 60;
    reset();
    if (commit) onRefresh();
  }
  const indicator = (refreshing || (enabled && distance > 18)) && (
    <div className="oo-pull" role="status" style={{ transform: `translateY(${Math.max(0, distance - 18)}px)` }}>
      {refreshing ? <><LoaderCircle size={17} className="oo-spin" aria-hidden="true" />{t('正在刷新')}</>
        : <><ArrowDown size={17} className={distance >= 60 ? 'oo-pull-ready' : ''} />{t(distance >= 60 ? '松开刷新' : '下拉刷新')}</>}
    </div>
  );
  return { bindings: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: reset }, indicator };
}
