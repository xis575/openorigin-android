import type { ReactNode } from 'react';
import { BadgeCheck, BookOpen, ChevronDown, ChevronRight, HandHeart, MessagesSquare, Shirt, ThumbsUp, UserCircle } from 'lucide-react';
import type { AppPageNode } from '../lib/app-page';
import { useUiText } from '../lib/ui-language';
import './CommunityCards.css';

export function FeedbackCard({ data, open, children }: {
  data: Extract<AppPageNode, { kind: 'feedback-card' }>; open: (path: string) => void; children: ReactNode;
}) {
  const { t } = useUiText();
  return <article className="oo-feedback-card" data-page-anchor={data.anchor}>
    <header>
      {data.profile && <button type="button" onClick={() => open(data.profile!)}><UserCircle size={20} /><bdi>{data.author || t('成员资料')}</bdi><ChevronRight size={14} /></button>}
      {data.time && <time>{data.time}</time>}
    </header>
    {(data.badge || data.staff) && <div className="oo-feedback-state">
      {data.badge && <strong>{data.badge}</strong>}
      {data.staff && <span><BadgeCheck size={14} />{t('站主已回复')}</span>}
    </div>}
    {children}
    {data.voteLogin && <button type="button" className="oo-feedback-support" onClick={() => open(data.voteLogin!)}>
      <ThumbsUp size={16} />{t('登录后支持')}<span>{data.votes}</span>
    </button>}
  </article>;
}

export function GuideSection({ data, path, children }: {
  data: Extract<AppPageNode, { kind: 'guide-section' }>; path: string; children: ReactNode;
}) {
  const Icon = data.anchor === 'about-feedback' ? MessagesSquare : data.anchor === 'about-cosmetics' ? Shirt :
    data.anchor === 'about-github' ? HandHeart : BookOpen;
  const selected = path.split('#')[1];
  return <details className="oo-community-guide" data-page-anchor={data.anchor} open={selected ? data.anchor === selected : data.anchor === 'about-rules'}>
    <summary><Icon size={20} /><span>{data.title}</span><ChevronDown size={18} /></summary>
    <div>{children}</div>
  </details>;
}
