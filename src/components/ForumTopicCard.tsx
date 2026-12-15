import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, Clock3, Coins, Eye, Heart, MessageCircle, Share2, UserRound } from 'lucide-react';
import type { AppTopicCard } from '../lib/app-page';
import { useUiText } from '../lib/ui-language';
import { FORUM_ORIGIN, shareForumPage } from '../lib/native';
import { ReadBadge, useTopicRead } from '../lib/visited';

export function ForumAvatar({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <span className="oo-forum-avatar" aria-hidden="true">{src && !failed ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <UserRound size={25} aria-label={name} />}</span>;
}

export function ForumTopicMetrics({ metrics }: { metrics: Array<AppTopicCard['metrics'][number] & { content?: ReactNode }> }) {
  const { t } = useUiText();
  const icons = { coins: Coins, views: Eye, likes: Heart, replies: MessageCircle, other: null };
  if (!metrics.length) return null;
  return <dl className="oo-forum-topic-metrics" aria-label={t("帖子统计")}>{metrics.map((metric, index) => {
    const Icon = icons[metric.kind];
    return <div key={index} title={metric.detail}><dt>{Icon && <Icon size={15} aria-hidden="true" />}{t(metric.label)}</dt><dd>{metric.value}{metric.content}</dd>{metric.kind === 'coins' && <small>{metric.detail}</small>}</div>;
  })}</dl>;
}

export default function ForumTopicCard({ topic, onNavigate, children }: { topic: AppTopicCard; onNavigate: (path: string) => void; children?: ReactNode }) {
  const { t } = useUiText();
  const [failedCover, setFailedCover] = useState<string>();
  const visited = useTopicRead(new URL(topic.href, FORUM_ORIGIN).searchParams.get('id'));
  return <article className={`oo-cool-post oo-forum-topic${visited ? ' is-visited' : ''}`}>
    {(topic.author || topic.time) && <header className="oo-cool-post-header"><ForumAvatar src={topic.avatar} name={topic.author || ''} /><div className="oo-cool-post-author">
      {topic.author && (topic.authorHref ? <button type="button" onClick={() => onNavigate(topic.authorHref!)}>{topic.author}{topic.level && <small className="oo-forum-level">{topic.level}</small>}</button> : <span>{topic.author}{topic.level && <small className="oo-forum-level">{topic.level}</small>}</span>)}
      {topic.time && <time title={topic.timeDetail}>{topic.time}</time>}
    </div></header>}
    {topic.badges.length > 0 && <div className="oo-forum-topic-badges">{topic.badges.map((badge, index) => <span key={index} title={badge.detail}>{badge.label}</span>)}</div>}
    <button type="button" className="oo-cool-post-content" aria-label={`${t('阅读：')}${topic.title}${visited ? ' · ' + t('已读') : ''}`} onClick={() => onNavigate(topic.href)}><h2>{topic.title}</h2>
      {topic.cover && topic.cover !== failedCover && <div className="oo-cool-post-media"><img src={topic.cover} onError={() => setFailedCover(topic.cover)} alt={t("帖子图片")} loading="lazy" referrerPolicy="no-referrer" /></div>}
      {topic.summary && <p className="oo-cool-post-summary">{topic.summary}</p>}
      <span className="oo-forum-topic-open">{t("阅读帖子")}<ArrowRight size={15} />{visited && <ReadBadge />}</span>
    </button>
    {topic.tags.length > 0 && <div className="oo-forum-topic-tags" aria-label={t("帖子标签")}>{topic.tags.map((tag, index) => tag.href ? <button type="button" key={index} onClick={() => onNavigate(tag.href!)}>{tag.label}</button> : <span key={index}>{tag.label}</span>)}</div>}
    <ForumTopicMetrics metrics={topic.metrics} />
    {topic.latestReply && <p className="oo-forum-topic-latest" title={topic.latestReply.detail}><Clock3 size={14} aria-hidden="true" />{topic.latestReply.detail || topic.latestReply.text}{topic.latestReply.detail && !topic.latestReply.detail.includes(topic.latestReply.text) && <span> · {topic.latestReply.text}</span>}</p>}
    <div className="oo-feed-actions oo-topic-shortcuts">
      <button type="button" onClick={() => onNavigate(topic.href.split('#')[0] + '#post-comments')}><MessageCircle size={17} />{t('查看评论')}</button>
      <button type="button" onClick={() => shareForumPage(topic.title, topic.href)} aria-label={t('分享帖子')}><Share2 size={17} />{t('分享')}</button>
    </div>
    {children}
  </article>;
}
