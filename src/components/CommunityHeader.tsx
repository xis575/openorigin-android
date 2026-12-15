import { useEffect, useRef, type FormEvent, type RefObject } from 'react';
import { Clock3, Flame, MessageCircle, Search, SlidersHorizontal, Star, Timer, TrendingUp, X } from 'lucide-react';
import { useUiText } from '../lib/ui-language';

export type CommunityFeed = 'all' | 'replies' | 'day' | 'hot' | 'heat' | 'featured';
export interface CommunityHeaderProps {
  value: string; onValue: (value: string) => void; onClear: () => void;
  onSubmit: (event: FormEvent) => void; formRef: RefObject<HTMLFormElement | null>;
  onFilters: () => void; placeholder?: string;
  feed?: CommunityFeed; onFeed?: (feed: CommunityFeed) => void;
}

const channels = [
  { id: 'all', label: '最新', Icon: Clock3 }, { id: 'replies', label: '回复', Icon: MessageCircle },
  { id: 'day', label: '24h新帖', Icon: Timer }, { id: 'hot', label: '24h热门', Icon: Flame },
  { id: 'heat', label: '累计热度', Icon: TrendingUp }, { id: 'featured', label: '精选', Icon: Star },
] as const;

export default function CommunityHeader({ value, onValue, onClear, onSubmit, formRef, feed, onFeed, onFilters, placeholder }: CommunityHeaderProps) {
  const { t } = useUiText();
  const activeChannel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Back/forward navigation can also change the active channel.
    activeChannel.current?.scrollIntoView?.({
      block: 'nearest', inline: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [feed]);
  return <div className="oo-cool-header">
    <div className="oo-cool-appbar">
      <form ref={formRef} onSubmit={onSubmit} role="search" className="oo-cool-search">
        <label htmlFor="community-search" className="sr-only">{t('搜索社区帖子')}</label>
        <input id="community-search" type="search" maxLength={128} value={value} onChange={event => onValue(event.target.value)}
          placeholder={placeholder || t('搜索 openorigin')} enterKeyHint="search" autoComplete="off" />
        {value && <button type="button" className="oo-cool-search-clear" aria-label={t('清空搜索')}
          onMouseDown={event => event.preventDefault()} onClick={() => { onClear(); formRef.current?.querySelector('input')?.focus(); }}><X size={18} /></button>}
        <button type="submit" className="oo-cool-search-go" aria-label={t('搜索帖子')}><Search size={20} /></button>
      </form>
      <button type="button" className="oo-filter-trigger" onClick={onFilters} aria-label={t('打开完整筛选')}>
        <SlidersHorizontal size={17} /><span>{t('筛选')}</span>
      </button>
    </div>
    {onFeed && <nav className="oo-cool-channels" aria-label={t('帖子频道')}>
      {channels.map(({ id, label, Icon }) => <button key={id} type="button" data-feed={id}
        ref={feed === id ? activeChannel : null} className={feed === id ? 'is-active' : ''}
        aria-pressed={feed === id} onClick={() => onFeed(id)}>
        <Icon size={16} strokeWidth={2} aria-hidden="true" /><span>{t(label)}</span>
      </button>)}
    </nav>}
  </div>;
}
