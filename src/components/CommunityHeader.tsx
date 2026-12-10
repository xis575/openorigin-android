import { useEffect, useState, type FormEvent, type RefObject } from 'react';
import { Grid2X2, Mail, Menu, Search, UserRound, X } from 'lucide-react';

export type CommunityFeed = 'all' | 'replies' | 'day' | 'hot' | 'heat' | 'featured';
export interface CommunityHeaderProps {
  value: string; onValue: (value: string) => void; onClear: () => void;
  onSubmit: (event: FormEvent) => void; formRef: RefObject<HTMLFormElement | null>;
  feed: CommunityFeed; onFeed: (feed: CommunityFeed) => void; onProfile: () => void; onCreate: () => void;
  onMessages?: () => void; onCategories?: () => void; onEvents?: () => void; onRanks?: () => void;
  avatar?: string; userName?: string;
}

export default function CommunityHeader({ value, onValue, onClear, onSubmit, formRef, feed, onFeed, onProfile, onCreate, onMessages, onCategories, avatar, userName }: CommunityHeaderProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [avatar]);
  return <div className="oo-cool-header">
    <div className="oo-cool-appbar">
      <button type="button" className="oo-cool-account" onClick={onProfile} aria-label={userName ? `个人中心：${userName}` : '登录与个人中心'}>{avatar && !failed ? <img src={avatar} alt="" onError={() => setFailed(true)} /> : <UserRound size={24} fill="currentColor" strokeWidth={1.1} />}</button>
      <form ref={formRef} onSubmit={onSubmit} role="search" className={`oo-cool-search${value ? ' has-value' : ''}`}>
        <label htmlFor="community-search" className="sr-only">搜索社区帖子</label><input id="community-search" type="search" value={value} onChange={(event) => onValue(event.target.value)} placeholder="搜索 openorigin" enterKeyHint="search" autoComplete="off" />
        {value && <button type="button" className="oo-cool-search-clear" onClick={onClear} aria-label="清空搜索"><X size={16} /></button>}<button type="submit" className="oo-cool-search-go" aria-label="搜索帖子"><Search size={21} strokeWidth={1.8} /></button>
      </form>
      <button type="button" className="oo-cool-appbar-action" aria-label="全部板块" onClick={onCategories || onCreate}><Grid2X2 size={22} strokeWidth={1.9} /></button><button type="button" className="oo-cool-appbar-action" aria-label="消息中心" onClick={onMessages || onProfile}><Mail size={24} strokeWidth={1.8} /></button>
    </div>
    <div className="oo-cool-channel-row"><nav className="oo-cool-channels" aria-label="帖子频道">{([{ id: 'all', label: '最新' }, { id: 'replies', label: '回复' }, { id: 'day', label: '24h新帖' }, { id: 'hot', label: '24h热门' }, { id: 'heat', label: '累计热度' }, { id: 'featured', label: '精选' }] as const).map((item) => <button key={item.id} type="button" className={feed === item.id ? 'is-active' : ''} aria-pressed={feed === item.id} onClick={(event) => { onFeed(item.id); event.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); }}>{item.label}</button>)}</nav><button type="button" className="oo-cool-channel-menu" onClick={onCategories || onProfile} aria-label="打开全部板块"><Menu size={19} /></button></div>
  </div>;
}
