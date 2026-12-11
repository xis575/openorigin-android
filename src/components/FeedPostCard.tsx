import { useEffect, useState } from 'react';
import { useUiText } from '../lib/ui-language';
import { Eye, Heart, LockKeyhole, MessageCircle, Share2, UserRound } from 'lucide-react';
import type { Post } from '../lib/forum';

export interface FeedPostCardProps { post: Post; onOpen: (path: string) => void; onShare: (title: string, path: string) => void }

export default function FeedPostCard({ post, onOpen, onShare }: FeedPostCardProps) {
  const { t } = useUiText();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => { setAvatarFailed(false); setCoverFailed(false); }, [post.avatar, post.cover]);
  const subtitle = [post.time, post.section ? `${t('来自')}${post.section}` : undefined].filter(Boolean).join(' · ');
  return <article className="oo-cool-post">
    <header className="oo-cool-post-header"><span className="oo-cool-post-avatar">{post.avatar && !avatarFailed ? <img src={post.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} /> : <UserRound size={24} fill="currentColor" strokeWidth={1.2} />}</span><div className="oo-cool-post-author">{post.authorUrl ? <button type="button" onClick={() => onOpen(post.authorUrl!)}>{post.author || 'openorigin'}{post.authorLevel && <small>{post.authorLevel}</small>}</button> : <span>{post.author || 'openorigin'}{post.authorLevel && <small>{post.authorLevel}</small>}</span>}{subtitle && <p>{subtitle}</p>}</div></header>
    <button type="button" className="oo-cool-post-content" onClick={() => onOpen(post.href)} aria-label={`${t('阅读：')}${post.title}`}><h2>{post.locked && <LockKeyhole size={15} />}{post.title}</h2>{post.cover && !coverFailed && <div className="oo-cool-post-media"><img src={post.cover} alt={t('帖子图片')} loading="lazy" referrerPolicy="no-referrer" onError={() => setCoverFailed(true)} /></div>}{post.summary && <p className="oo-cool-post-summary">{post.summary}</p>}</button>
    {post.tags.length > 0 && <div className="oo-cool-post-tags">{post.tags.slice(0, 4).map((tag) => { const link = post.tagLinks?.find((item) => item.name === tag); return link ? <button type="button" key={tag} onClick={() => onOpen(link.href)}>#{tag}</button> : <span key={tag}>#{tag}</span>; })}</div>}{post.locked && <div className="oo-cool-post-lock"><LockKeyhole size={12} />{post.locked}</div>}
    <footer className="oo-cool-post-footer"><span className="oo-feed-metric" aria-label={`${post.views || '0'}${t('次阅读')}`}><Eye size={18} />{post.views || '0'}</span><button type="button" onClick={() => onOpen(post.href.split('#')[0] + '#post-comments')} aria-label={t('查看回复')}><MessageCircle size={18} /><span>{post.replies || t('评论')}</span></button><span className="oo-feed-metric" aria-label={`${post.likes || '0'}${t('个赞')}`}><Heart size={18} />{post.likes || '0'}</span><button type="button" onClick={() => onShare(post.title, post.href)} aria-label={t('分享帖子')}><Share2 size={17} /></button></footer>
  </article>;
}
