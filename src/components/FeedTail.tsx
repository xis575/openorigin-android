import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useUiText } from '../lib/ui-language';

const preload = 480;

interface FeedTailProps {
  rootRef: RefObject<HTMLElement | null>;
  nextUrl: string;
  enabled: boolean;
  loading: boolean;
  onLoad: () => void;
}

export default function FeedTail({ rootRef, nextUrl, enabled, loading, onLoad }: FeedTailProps) {
  const { t } = useUiText();
  const tail = useRef<HTMLDivElement>(null);
  const ready = enabled && !loading;
  const load = useEffectEvent((url: string) => {
    if (ready && url === nextUrl) onLoad();
  });

  useEffect(() => {
    const root = rootRef.current, target = tail.current;
    if (!ready || !root || !target) return;
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(entries => {
        if (target.isConnected && entries.some(entry => entry.isIntersecting)) load(nextUrl);
      }, { root, rootMargin: `0px 0px ${preload}px 0px` });
      observer.observe(target);
      return () => observer.disconnect();
    }
    // Older WebViews also need to fill a short first page without a scroll event.
    const check = () => {
      if (root.clientHeight > 0 && root.scrollHeight - root.scrollTop - root.clientHeight <= preload) load(nextUrl);
    };
    root.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    check();
    return () => {
      root.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [ready, nextUrl, rootRef]);

  return <div ref={tail} className="oo-feed-tail" role="status">
    {loading && <><LoaderCircle size={17} className="oo-spin" aria-hidden="true" />{t('加载中')}</>}
  </div>;
}
