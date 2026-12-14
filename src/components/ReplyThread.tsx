import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Check, ChevronDown, Flag, Link2, LoaderCircle, MessageCircle, MoreHorizontal, Share2, ThumbsUp, UserRound } from 'lucide-react';
import type { ReaderReply } from '../lib/post';
import { copyText, forumUrl, openAppPage, openForumPage } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import './ReplyThread.css';

export function ReaderAvatar({ name, src, onClick }: { name?: string; src?: string; onClick?: () => void }) {
  const { t } = useUiText();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <button className="oo-reader-avatar" type="button" onClick={onClick} disabled={!onClick} aria-label={name ? `查看${name}的主页` : t("作者头像")}>{src && !failed ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : name ? name.slice(0, 1) : <UserRound size={19} />}</button>;
}

interface Thread { root: ReaderReply; children: ReaderReply[] }

// Replies arrive in DOM order. An orphan (focus page or author filter) stands alone;
// never attach a child to the preceding user merely because the two were adjacent.
export function groupReplies(replies: ReaderReply[]): Thread[] {
  const threads: Thread[] = [];
  const owners = new Map<string, Thread>();
  for (const reply of replies) {
    const parent = reply.parentId && owners.get(reply.parentId);
    if (parent) {
      parent.children.push(reply);
      owners.set(reply.id, parent);
    } else {
      const thread = { root: reply, children: [] };
      threads.push(thread);
      owners.set(reply.id, thread);
    }
  }
  return threads;
}

interface Actions {
  highlight: string; blocked: boolean; reported: Set<string>; reacting: Set<string>;
  onRichClick: (event: MouseEvent<HTMLElement>) => void;
  onReply: (reply: ReaderReply) => void;
  onShare: (reply: ReaderReply) => void;
  onReact: (reply: ReaderReply) => void;
  onReport: (reply: ReaderReply) => void;
}

function ReplyRow({ reply, nested = false, actions }: { reply: ReaderReply; nested?: boolean; actions: Actions }) {
  const { t } = useUiText();
  const { blocked, highlight, reported, reacting, onRichClick, onReply, onShare, onReact, onReport } = actions;
  const openProfile = reply.authorUrl ? () => openForumPage(reply.authorUrl!) : undefined;
  const reportedHere = reported.has(reply.id);
  const liking = reacting.has(reply.id);
  const target = ' ' + (reply.floor || reply.author);
  const labels = [reply.pinned && t('置顶'), reply.isAuthor && t('楼主')].filter(Boolean).join(' · ');
  const floor = reply.floor && (reply.share
    ? <button type="button" className="oo-reply-floor" aria-label={t('复制评论链接') + target}
      onClick={() => void copyText(forumUrl(reply.share!.path))}><Link2 size={13}/>{reply.floor}</button>
    : <span className="oo-reply-floor">{reply.floor}</span>);
  return <article className={`oo-reader-reply${nested ? ' is-nested' : ''}${highlight === reply.id ? ' is-reply-target' : ''}`} data-reply-anchor={reply.id}>
    {!nested && <ReaderAvatar name={reply.author} src={reply.avatar} onClick={openProfile} />}
    <div className="oo-reader-reply-main">
      <header>
        {nested && floor}
        <button className="oo-reply-name" type="button" disabled={!openProfile} onClick={openProfile}>{reply.author}</button>
        {!nested && reply.level && <small>{reply.level}</small>}
        {labels && <span className="oo-reply-label">{labels}</span>}
        {nested ? <span className="oo-reply-colon">：</span> : floor}
      </header>
      {reply.html && <div className="oo-reader-body oo-reader-reply-body" onClick={onRichClick} dangerouslySetInnerHTML={{ __html: reply.html }} />}
      {reply.notice && <p className="oo-reader-reply-notice">{reply.notice}</p>}
      <footer>
        <time>{reply.time}</time>
        {!reply.notice && <button type="button" className="oo-reply-write" onClick={() => onReply(reply)}>
          <MessageCircle size={18}/><span>{t('回复')}</span>
        </button>}
        {reply.reaction
          ? <button type="button" className="oo-reply-like" aria-pressed={reply.reaction.active} disabled={blocked || liking}
            aria-label={t(reply.reaction.active ? '取消点赞评论' : '点赞评论') + target} onClick={() => onReact(reply)}>
            {liking ? <LoaderCircle className="oo-spin" size={18}/> : <ThumbsUp size={18} fill={reply.reaction.active ? 'currentColor' : 'none'}/>}
            {reply.reaction.count > 0 && <span>{reply.reaction.count}</span>}
          </button>
          : reply.likes && reply.likes !== '0' && <span className="oo-reply-like"><ThumbsUp size={17}/>{reply.likes}</span>}
        {reply.share && <button type="button" aria-label={t('分享评论') + target} onClick={() => onShare(reply)}><Share2 size={17}/></button>}
        {reply.report && <button type="button" className="oo-reply-report-trigger" disabled={reportedHere || blocked}
          aria-label={t(reportedHere ? '已举报' : '举报评论') + target} onClick={() => onReport(reply)}>
          {reportedHere ? <Check size={17}/> : <Flag size={16}/>}
        </button>}
        {reply.manage && <button type="button" className="oo-reply-manage" disabled={blocked}
          aria-label={t('评论管理') + target} onClick={() => openAppPage(reply.href)}><MoreHorizontal size={19}/></button>}
      </footer>
    </div>
  </article>;
}

const previewSize = 2;
export function ReplyThread({ thread, expanded, onToggle, ...actions }: Actions & {
  thread: Thread; expanded: boolean; onToggle: () => void;
}) {
  const { t } = useUiText();
  const { root, children } = thread;
  const groupId = useId();
  const start = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDivElement>(null);
  const manual = useRef(false);
  const motion = useRef<Animation | null>(null);
  const [retained, setRetained] = useState(false);

  // Keep the outgoing rows mounted only for the duration of a user-initiated
  // collapse. Anchor navigation must be able to measure all rows immediately.
  useLayoutEffect(() => {
    const el = more.current;
    const animate = manual.current;
    manual.current = false;
    if (!el || !animate || !el.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      motion.current?.cancel();
      motion.current = null;
      setRetained(expanded);
      return;
    }
    // Sample the current frame before cancelling to allow mid-flight reversal.
    const from = motion.current ? el.getBoundingClientRect().height : expanded ? 0 : el.scrollHeight;
    const opacity = motion.current ? getComputedStyle(el).opacity : expanded ? '0' : '1';
    motion.current?.cancel();
    if (expanded) setRetained(true);
    const animation = el.animate([
      { height: from + 'px', opacity },
      { height: (expanded ? el.scrollHeight : 0) + 'px', opacity: expanded ? '1' : '0' },
    ], { duration: expanded ? 260 : 210, easing: 'cubic-bezier(.2,0,0,1)', fill: 'both' });
    motion.current = animation;
    animation.onfinish = () => {
      if (motion.current !== animation) return;
      motion.current = null;
      animation.cancel();
      setRetained(expanded);
    };
  }, [expanded]);
  useLayoutEffect(() => () => { motion.current?.cancel(); motion.current = null; }, []);
  return <div className="oo-reply-thread" ref={start}>
    <ReplyRow reply={root} actions={actions}/>
    {children.length > 0 && <div className="oo-thread-inset">
      <div id={groupId}>
        {children.slice(0, previewSize).map(child => <ReplyRow key={child.id} reply={child} nested actions={actions}/>)}
        {children.length > previewSize && <div ref={more} className="oo-thread-more" inert={!expanded} aria-hidden={!expanded}>
          {(expanded || retained) && children.slice(previewSize).map(child =>
            <ReplyRow key={child.id} reply={child} nested actions={actions}/>)}
        </div>}
      </div>
      {children.length > previewSize && <button type="button" className="oo-thread-toggle"
        aria-expanded={expanded} aria-controls={groupId} onClick={() => {
          manual.current = true;
          const anchor = start.current;
          if (expanded && anchor && anchor.getBoundingClientRect().top < 0) {
            anchor.scrollIntoView({ block: 'start' });
          }
          onToggle();
        }}>
        {expanded ? t('收起回复') : t('查看全部') + ' ' + children.length + ' ' + t('条回复')}
        <ChevronDown size={15}/>
      </button>}
    </div>}
  </div>;
}
