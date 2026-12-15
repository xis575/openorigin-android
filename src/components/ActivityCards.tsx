import { ArrowUpRight, Bell, BookOpen, CheckCheck, ChevronDown, ChevronRight, Clock3, Heart, MessageSquareText, NotebookPen, Share2, ShieldCheck, Sparkles, UserRound, UserRoundPlus } from 'lucide-react';
import { useState } from 'react';
import type { GrowthEntry } from '../lib/growth-timeline';
import { caseDestination } from '../lib/messages';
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
  caseUpdate?: boolean;
  inlineOnly?: boolean;
  onRead: () => void;
  onOpen: (href: string) => void;
}

export function NotificationCard({ messageId, title, href, body, time, author, avatar, unread, unreadLabel, staff, compact, caseUpdate, inlineOnly, onRead, onOpen }: NotificationProps) {
  const { t } = useUiText();
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState<string>();
  const { Icon, tone } = activityStyle(title + ' ' + (body?.slice(0, 50) || ''), staff);
  const target = href ? new URL(href, FORUM_ORIGIN) : null;
  const action = target?.origin === FORUM_ORIGIN && target.pathname === '/msg' ? '查看帖子' : '查看详情';
  const head = <span className="oo-activity-head">
    <span className="oo-activity-icon" data-tone={tone} aria-hidden="true">
      {avatar && failed !== avatar ? <img src={avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(avatar)} /> : <Icon size={20} />}
    </span>
    <strong className="oo-activity-title">{title}</strong>
    {unread && <span className="oo-inbox-unread"><span />{unreadLabel || t('未读')}</span>}
  </span>;
  const local = inlineOnly || !href;
  const long = compact && local && body && (Array.from(body).length > 60 || body.split('\n').length > 3);
  const contents = <>
    {head}
    {body && <span className={'oo-activity-body' + (local && (!long || expanded) ? ' is-full' : '')}>{body}</span>}
    {(author || time || !local || long) && <span className="oo-activity-foot">
      {author && <bdi>{author}</bdi>}
      {time && <time><Clock3 size={13} aria-hidden="true" />{time}</time>}
      {long && <span className="oo-activity-go">{t(expanded ? '收起全文' : '展开全文')}<ChevronDown size={14} aria-hidden="true" /></span>}
      {!local && <span className="oo-activity-go">{t(action)}<ChevronRight size={14} aria-hidden="true" /></span>}
    </span>}
  </>;
  const className = `oo-activity-card ${compact ? 'oo-inbox-row' : 'oo-forum-message-open'}${unread ? ' is-unread' : ''}`;
  const noticeId = unread ? messageId : undefined;
  // Personal case updates are not announcements. Without a per-item link,
  // expand only this row; the account list is an independent, labelled action.
  if (caseUpdate && !staff) {
    const kind = target && caseDestination(target);
    const direct = kind === 'detail' && href;
    const listLabel = kind === 'cases' ? '处置与申诉列表' : kind === 'appeals' ? '账号申诉' : undefined;
    return <div className={className + ' oo-case-update'} data-notice-id={noticeId}>
      <button type="button" className="oo-case-main" aria-expanded={direct ? undefined : expanded}
        onClick={() => {
          if (unread) onRead();
          if (direct) onOpen(direct);
          else setExpanded(value => !value);
        }}>
        {head}
        {body && <span className="oo-activity-body">{body}</span>}
        <span className="oo-activity-foot">
          {time && <time><Clock3 size={13} aria-hidden="true" />{time}</time>}
          <span className="oo-activity-go">{direct ? t('查看详情') : t(expanded ? '收起提醒' : '展开提醒')}
            {direct ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </span>
        </span>
      </button>
      {!direct && expanded && <div className="oo-case-summary">
        {messageId && <span>{t('通知编号')} <bdi>#{messageId}</bdi></span>}
        <p>{t('这条提醒没有附上具体案件的链接。')}</p>
        {listLabel && href && <button type="button" className="oo-case-secondary" onClick={() => onOpen(href)}>
          <ShieldCheck size={16} aria-hidden="true" />{t(listLabel)}<ChevronRight size={16} aria-hidden="true" />
        </button>}
      </div>}
    </div>;
  }
  if (long) return <button type="button" data-notice-id={noticeId} className={className}
    aria-expanded={expanded} onClick={() => { if (unread) onRead(); setExpanded(value => !value); }}>{contents}</button>;
  return !local && href ? <button type="button" data-notice-id={noticeId} className={className} onClick={() => { if (unread) onRead(); onOpen(href); }}>{contents}</button>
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
