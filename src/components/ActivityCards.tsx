import { ArrowUpRight, Bell, BookOpen, CheckCheck, ChevronRight, Clock3, Heart, MessageSquareText, NotebookPen, Share2, ShieldCheck, Sparkles, UserRound, UserRoundPlus } from 'lucide-react';
import { useState } from 'react';
import type { GrowthEntry } from '../lib/growth-timeline';
import { FORUM_ORIGIN } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import './ActivityCards.css';

function activityStyle(title: string, staff = false, growth = false) {
  if (staff || /站务|管理|申诉/.test(title)) return { Icon: ShieldCheck, tone: 'jade' };
  if (/点赞|喜欢|获赞/.test(title)) return { Icon: Heart, tone: 'rose' };
  if (/发布|发表|发帖|创作/.test(title)) return { Icon: NotebookPen, tone: 'amber' };
  if (/资料|设置/.test(title)) return { Icon: UserRound, tone: 'violet' };
  if (/分享/.test(title)) return { Icon: Share2, tone: 'jade' };
  if (/回复|评论|提及|讨论/.test(title)) return { Icon: MessageSquareText, tone: 'blue' };
  if (/关注|作者|邀请|加入/.test(title)) return { Icon: UserRoundPlus, tone: 'violet' };
  if (/签到|连续/.test(title)) return { Icon: CheckCheck, tone: 'jade' };
  if (/学习|阅读/.test(title)) return { Icon: BookOpen, tone: 'violet' };
  if (growth || /成长|奖励|经验/.test(title)) return { Icon: Sparkles, tone: 'amber' };
  return { Icon: Bell, tone: 'blue' };
}

interface NotificationProps {
  messageId?: string;
  title: string;
  body?: string;
  href?: string;
  author?: string;
  avatar?: string;
  time?: string;
  unread: boolean;
  unreadLabel?: string;
  staff?: boolean;
  compact?: boolean;
  onOpen: (href: string) => void;
}

export function NotificationCard({ messageId, title, href, body, time, author, avatar, unread, unreadLabel, staff, compact, onOpen }: NotificationProps) {
  const { t } = useUiText();
  const [failed, setFailed] = useState<string>();
  const { Icon, tone } = activityStyle(title + ' ' + (body?.slice(0, 50) || ''), staff);
  const target = href ? new URL(href, FORUM_ORIGIN) : null;
  const action = target?.origin === FORUM_ORIGIN && target.pathname === '/msg' ? '查看帖子' : '查看详情';
  const contents = <>
    <span className="oo-activity-head">
      <span className="oo-activity-icon" data-tone={tone} aria-hidden="true">
        {avatar && failed !== avatar ? <img src={avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(avatar)} /> : <Icon size={20} />}
      </span>
      <strong className="oo-activity-title">{title}</strong>
      {unread && <span className="oo-inbox-unread"><span />{unreadLabel || t('未读')}</span>}
    </span>
    {body && <span className="oo-activity-body">{body}</span>}
    {(author || time || href) && <span className="oo-activity-foot">
      {author && <bdi>{author}</bdi>}
      {time && <time><Clock3 size={13} aria-hidden="true" />{time}</time>}
      {href && <span className="oo-activity-go">{t(action)}<ChevronRight size={14} aria-hidden="true" /></span>}
    </span>}
  </>;
  const className = `oo-activity-card ${compact ? 'oo-inbox-row' : 'oo-forum-message-open'}${unread ? ' is-unread' : ''}`;
  const noticeId = unread ? messageId : undefined;
  return href ? <button type="button" data-notice-id={noticeId} className={className} onClick={() => onOpen(href)}>{contents}</button>
    : <div data-notice-id={noticeId} className={className}>{contents}</div>;
}

export function GrowthTimeline({ entries, onOpen }: { entries: GrowthEntry[]; onOpen: (href: string) => void }) {
  return <ol className="oo-growth-timeline">
    {entries.map(({ title, time, delta, href }, index) => {
      const { Icon, tone } = activityStyle(title, false, true);
      const detail = <>
        <span className="oo-growth-detail"><strong>{title}</strong><time>{time}</time></span>
        {delta && <bdi className={`oo-growth-delta${/^[-−]/.test(delta) ? ' is-debit' : ''}`}>{delta}</bdi>}
        {href && <ArrowUpRight size={18} aria-hidden="true" />}
      </>;
      return <li key={index} className="oo-growth-entry">
        <span className="oo-activity-icon" data-tone={tone} aria-hidden="true"><Icon size={18} /></span>
        {href ? <button type="button" className="oo-growth-record" onClick={() => onOpen(href)}>{detail}</button>
          : <div className="oo-growth-record">{detail}</div>}
      </li>;
    })}
  </ol>;
}
