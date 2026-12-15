import { memo, useEffect, useState } from 'react';
import { useUiText } from '../lib/ui-language';
import { ChevronRight, Coins, Eye, Heart, LockKeyhole, MessageCircle, Share2, UserRound } from 'lucide-react';
import type { Post } from '../lib/forum';
import { ReadBadge, useTopicRead } from '../lib/visited';

export interface FeedPostCardProps { post: Post; sectionName?: string; onOpen: (path: string, card?: HTMLElement | null) => void; onShare: (title: string, path: string) => void }

function FeedPostCard({ post, sectionName = post.section, onOpen, onShare }: FeedPostCardProps) {
  const { t } = useUiText();
  const visited = useTopicRead(post.id);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => { setAvatarFailed(false); setCoverFailed(false); }, [post.avatar, post.cover]);
  const subtitle = [post.time, sectionName ? `${t('来自')}${sectionName}` : undefined].filter(Boolean).join(' · ');
  const authorUrl = post.authorUrl;
  const author = <>
    <span className="oo-cool-post-avatar">{post.avatar && !avatarFailed
      ? <img src={post.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
      : <UserRound size={24} fill="currentColor" strokeWidth={1.2} />}</span>
    <span className="oo-feed-byline">
      <span><bdi>{post.author || 'openorigin'}</bdi>{post.authorLevel && <small>{post.authorLevel}</small>}
        {authorUrl && <ChevronRight size={15} aria-hidden="true" />}</span>
      {subtitle && <small>{subtitle}</small>}
    </span>
  </>;
  return <article className={`oo-cool-post${visited ? ' is-visited' : ''}`}>
    <header className="oo-cool-post-header">{authorUrl
      ? <button type="button" className="oo-feed-author" onClick={() => onOpen(authorUrl)}>{author}</button>
      : author}
      {visited && <ReadBadge />}
    </header>
    <button type="button" className="oo-cool-post-content" onClick={event => onOpen(post.href, event.currentTarget.closest('article'))} aria-label={`${t('阅读：')}${post.title}${visited ? ' · ' + t('已读') : ''}`}><h2>{post.locked && <LockKeyhole size={15} />}{post.title}</h2>{post.cover && !coverFailed && <div className="oo-cool-post-media"><img src={post.cover} alt={t('帖子图片')} loading="lazy" referrerPolicy="no-referrer" onError={() => setCoverFailed(true)} /></div>}{post.summary && <p className="oo-cool-post-summary">{post.summary}</p>}</button>
    {post.tags.length > 0 && <div className="oo-cool-post-tags">{post.tags.slice(0, 4).map((tag) => { const link = post.tagLinks?.find((item) => item.name === tag); return link ? <button type="button" key={tag} onClick={() => onOpen(link.href)}>#{tag}</button> : <span key={tag}>#{tag}</span>; })}</div>}{post.locked && <div className="oo-cool-post-lock"><LockKeyhole size={12} />{post.locked}</div>}
    <footer className="oo-cool-post-footer">
      {(post.receivedCoins || post.views || post.likes) && <div className="oo-feed-metrics">
        {post.receivedCoins && <span title={t('获投O币')}><Coins size={15} aria-hidden="true" /><span className="sr-only">{t('获投O币')}</span><bdi>{post.receivedCoins}</bdi></span>}
        {post.views && <span title={t('浏览')}><Eye size={15} aria-hidden="true" /><span className="sr-only">{t('浏览')}</span><bdi>{post.views}</bdi></span>}
        {post.likes && <span title={t('点赞')}><Heart size={15} aria-hidden="true" /><span className="sr-only">{t('点赞')}</span><bdi>{post.likes}</bdi></span>}
      </div>}
      <div className="oo-feed-actions">
        <button type="button" onClick={event => onOpen(post.href.split('#')[0] + '#post-comments', event.currentTarget.closest('article'))}>
          <MessageCircle size={16} /><span>{t('回复')}{post.replies && ' ' + post.replies}</span>
        </button>
        <button type="button" onClick={() => onShare(post.title, post.href)} aria-label={t('分享帖子')}><Share2 size={16} />{t('分享')}</button>
      </div>
    </footer>
  </article>;
}

export default memo(FeedPostCard);
