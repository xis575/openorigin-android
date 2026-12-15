import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Button, Card } from 'konsta/react';
import { ArrowRight, Bell, ChevronRight, CircleAlert, LogIn, Mail, MessageCircle, ShieldCheck, SlidersHorizontal, SquarePen } from 'lucide-react';
import FeedTail from './FeedTail';
import { useNoticeRead } from './NoticeRead';
import { NotificationCard } from './ActivityCards';
import type { HomeData } from '../lib/forum';
import { loadMessageInbox, MessageAccessError, messageRoutes, type InboxMessage, type MessageInbox, type MessageKind } from '../lib/messages';
import { FORUM_ORIGIN, openForumPage, openAppPage } from '../lib/native';
import './MessageCenter.css';

interface MessageCenterProps {
  rootRef: RefObject<HTMLElement | null>;
  active?: boolean;
  user: HomeData['user'];
  onLogin: () => void;
  initialKind?: MessageKind;
  refreshRevision?: number;
  onRefreshComplete?: (revision: number) => void;
  onKindChange?: (kind: MessageKind) => void;
  onOpenThread?: (href: string) => void;
}

const kinds: Array<{ id: MessageKind; label: string; Icon: typeof Bell }> = [
  { id: 'notifications', label: '通知', Icon: Bell },
  { id: 'letters', label: '私信', Icon: Mail },
  { id: 'staff', label: '站务', Icon: ShieldCheck },
];

const emptyNames: Record<MessageKind, string> = {
  notifications: '还没有新的通知', letters: '还没有私信会话', staff: '还没有站务消息',
};

function pageKey(path: string) {
  const url = new URL(path, FORUM_ORIGIN);
  url.searchParams.sort();
  return url.pathname + url.search;
}

function refreshPages(previous: MessageInbox[], result: MessageInbox): MessageInbox[] {
  const first = previous[0];
  // A new arrival can push the last row of page one onto page two. Only
  // reuse later pages when both the cursor and the ordered row identities match.
  if (previous.length < 2 || result.status !== 'ready' || !result.nextUrl || !first.nextUrl ||
      pageKey(result.nextUrl) !== pageKey(first.nextUrl) || result.hasPositionalIds || first.hasPositionalIds ||
      !result.items.length || result.items.length !== first.items.length) return [result];
  const unchanged = result.items.every((item, index) =>
    item.id === first.items[index].id && item.href === first.items[index].href);
  return unchanged ? [result, ...previous.slice(1)] : [result];
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '消息加载失败，请稍后重试。';
}

function ConversationRow({ item, onOpen }: { item: InboxMessage; onOpen: (href: string) => void }) {
  const [failedAvatar, setFailedAvatar] = useState<string>();
  return <button className={`oo-inbox-row${item.unread ? ' is-unread' : ''}`} type="button" onClick={() => onOpen(item.href)}>
    <span className="oo-inbox-avatar" aria-hidden="true">{item.avatar && item.avatar !== failedAvatar ? <img src={item.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedAvatar(item.avatar)} /> : Array.from(item.title)[0] || <MessageCircle size={21} />}</span>
    <span className="oo-inbox-row-body"><span className="oo-inbox-row-heading"><strong>{item.title}</strong>{item.time && <time>{item.time}</time>}</span>{item.body && <span className="oo-inbox-preview">{item.body}</span>}<span className="oo-inbox-row-meta">{item.unread && <span className="oo-inbox-unread"><span />{item.unreadLabel || '未读'}</span>}</span></span>
    <ChevronRight size={17} className="oo-inbox-chevron" aria-hidden="true" />
  </button>;
}

export default function MessageCenter({ rootRef, active = true, user, onLogin, onOpenThread, onKindChange, initialKind = 'notifications', refreshRevision = 0, onRefreshComplete }: MessageCenterProps) {
  const [kind, setKind] = useState<MessageKind>(initialKind);
  useEffect(() => setKind(initialKind), [initialKind]);
  const [revision, setRevision] = useState(0);
  const [pages, setPages] = useState<MessageInbox[]>([]);
  const inbox = pages[0];
  const reads = useNoticeRead(rootRef, active && Boolean(user) && inbox?.kind === kind, pages, user?.profileUrl);
  const nextUrl = useMemo(() => {
    const next = pages.at(-1)?.nextUrl;
    if (!next) return;
    const key = pageKey(next);
    return pages.some(page => pageKey(page.sourcePath) === key) ? undefined : next;
  }, [pages]);
  const items = useMemo(() => {
    const seen = new Set<string>();
    return pages.flatMap(page => page.items.filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    }));
  }, [pages]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{ message: string; nextPage?: boolean; fallbackPath?: string } | null>(null);
  const moreController = useRef<AbortController | null>(null);
  const [reconnectPending, setReconnectPending] = useState(false);
  const open = onOpenThread || openForumPage;
  const compose = () => onOpenThread ? onOpenThread(messageRoutes.letters) : openAppPage(messageRoutes.letters);

  const completedRefresh = useRef(refreshRevision);
  const notifyRefresh = useRef(onRefreshComplete);
  useEffect(() => { notifyRefresh.current = onRefreshComplete; }, [onRefreshComplete]);

  // Keep same-account rows mounted during refresh, never across inboxes or users.
  useLayoutEffect(() => {
    setPages([]);
    setError(null);
  }, [kind, user?.profileUrl]);

  useEffect(() => {
    const controller = new AbortController();
    moreController.current?.abort();
    moreController.current = null;
    setError(null);
    setLoadingMore(false);
    const done = () => {
      if (controller.signal.aborted) return;
      setLoading(false);
      if (refreshRevision !== completedRefresh.current) {
        completedRefresh.current = refreshRevision;
        notifyRefresh.current?.(refreshRevision);
      }
    };
    if (!user) { done(); return () => controller.abort(); }
    setLoading(true);
    loadMessageInbox(kind, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setPages(previous => refreshPages(previous, result));
    }).catch((reason) => {
      if (controller.signal.aborted) return;
      if (reason instanceof MessageAccessError) setPages([]);
      setError({ message: errorText(reason) });
    }).finally(done);
    return () => controller.abort();
  }, [kind, user?.profileUrl, revision, refreshRevision]);

  // An online event can precede the parent restoring active=true. Wait for
  // the visible panel, then retry only the failed read (never an action).
  useEffect(() => {
    const recover = () => { setReconnectPending(true); };
    window.addEventListener('online', recover);
    return () => window.removeEventListener('online', recover);
  }, []);
  useEffect(() => {
    if (!active || loading || loadingMore || !reconnectPending) return;
    setReconnectPending(false);
    if (!error || !user) return;
    if (error.nextPage) void loadMore();
    else setRevision(value => value + 1);
  }, [active, loading, loadingMore, error, user?.profileUrl, reconnectPending]);

  // Update only the exact contact that the server confirmed, without reloading
  // a long conversation list or treating a partially read thread as fully read.
  useEffect(() => {
    if (kind !== 'letters' || !user?.profileUrl) return;
    const acknowledged = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail || detail.owner !== user.profileUrl || typeof detail.path !== 'string' ||
          !Number.isSafeInteger(detail.unread) || detail.unread < 0) return;
      setPages(previous => previous.map(page => ({ ...page, items: page.items.map(item =>
        item.href === detail.path ? { ...item, unread: detail.unread > 0, unreadLabel: detail.unread ? String(detail.unread) : undefined } : item) })));
    };
    window.addEventListener('openorigin:thread-read', acknowledged);
    return () => window.removeEventListener('openorigin:thread-read', acknowledged);
  }, [kind, user?.profileUrl]);

  // A resume must not discard the older pages being read or retried.
  const resume = useEffectEvent(() => {
    if (!loading && pages.length < 2 && !moreController.current && !error?.nextPage) {
      // Block the scroll fallback immediately, before the first-page effect runs.
      setLoading(true);
      setRevision(value => value + 1);
    }
  });
  useEffect(() => {
    window.addEventListener('openorigin:resume', resume);
    return () => { window.removeEventListener('openorigin:resume', resume); moreController.current?.abort(); };
  }, []);

  // Do not keep an automatic page request alive under another screen or offline.
  useEffect(() => {
    if (active || !moreController.current) return;
    moreController.current.abort();
    moreController.current = null;
    setLoadingMore(false);
  }, [active]);

  async function loadMore() {
    if (!active || !nextUrl || loading || loadingMore || moreController.current) return;
    const controller = new AbortController();
    moreController.current = controller;
    setLoadingMore(true);
    setError(null);
    try {
      const result = await loadMessageInbox(kind, controller.signal, nextUrl);
      if (controller.signal.aborted) return;
      if (result.status === 'guest') { setPages([result]); return; }
      if (result.status === 'unsupported') {
        setError({ message: '暂时无法读取下一页消息。', nextPage: true, fallbackPath: nextUrl });
        return;
      }
      setPages(previous => [...previous, result]);
    } catch (reason) {
      if (!controller.signal.aborted) setError({ message: errorText(reason), nextPage: true });
    } finally {
      if (moreController.current === controller) {
        moreController.current = null;
        if (!controller.signal.aborted) setLoadingMore(false);
      }
    }
  }

  const retry = () => { if (!loading && !loadingMore) setRevision(value => value + 1); };
  const fallbackPath = error?.fallbackPath || (inbox?.status === 'unsupported' ? messageRoutes[kind] : undefined);
  const errorBanner = error && <div className="oo-inbox-error" role="alert">
    <CircleAlert size={18} /><span>{error.message}</span>
    {fallbackPath && <button type="button" onClick={() => openAppPage(fallbackPath)}>查看该页</button>}
    <button type="button" disabled={!active || loading || loadingMore} onClick={error.nextPage ? loadMore : retry}>重试</button>
  </div>;
  const guest = !user || inbox?.status === 'guest';
  function switchKind(next: MessageKind) {
    if (next === kind) return;
    rootRef.current?.scrollTo?.({ top: 0, behavior: 'instant' });
    setKind(next);
    onKindChange?.(next);
  }

  const selected = kinds.find((item) => item.id === kind)!;

  return <section className="oo-inbox" aria-label="消息中心">
    <header className="oo-inbox-heading">
      <h1>消息中心</h1>
      {!guest && kind !== 'letters' && inbox?.status === 'ready' && <button type="button" className="oo-inbox-categories"
        onClick={() => openAppPage(messageRoutes[kind])}><SlidersHorizontal size={17} aria-hidden="true" />分类与筛选</button>}
      {!guest && kind === 'letters' && <Button rounded inline className="oo-inbox-compose" onClick={compose}><SquarePen size={17} />发私信</Button>}
    </header>
    <div className="oo-inbox-tabs" data-kind={kind} role="tablist" aria-label="消息类型">
      {kinds.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" id={`inbox-tab-${id}`}
        aria-selected={kind === id} aria-controls="inbox-content" className={kind === id ? 'is-active' : ''}
        onClick={() => switchKind(id)}><Icon size={17} /><span>{label}</span></button>)}
    </div>

    <div key={kind} id="inbox-content" role="tabpanel" aria-labelledby={`inbox-tab-${kind}`} aria-busy={loading || loadingMore}>
      {guest ? <div className="oo-inbox-state"><span className="oo-inbox-state-icon"><Bell size={35} strokeWidth={1.5} /></span><h2>{user ? '请重新登录后查看消息' : '让每一次交流都有回声'}</h2><p>{user ? '当前登录状态已失效，重新登录即可继续。' : '登录 openorigin，接收回复、私信和站务消息。'}</p><Button rounded large onClick={onLogin}><LogIn size={18} />登录账号<ArrowRight size={18} /></Button></div> : <>
        {!error?.nextPage && errorBanner}
        {reads.expired ? <div className="oo-inbox-error" role="alert">
          <CircleAlert size={18} /><span>已读状态未同步，请刷新消息。</span>
          <button type="button" disabled={!active || loading} onClick={retry}>刷新</button>
        </div> : reads.failed && <div className="oo-inbox-error" role="alert">
          <CircleAlert size={18} /><span>已读状态未同步</span>
          <button type="button" disabled={!active || loading} onClick={reads.retry}>重试</button>
        </div>}
        {!inbox && !error ? <div className="oo-inbox-skeletons" role="status" aria-label="正在加载消息">
          {[0, 1, 2, 3].map((item) => <div className="oo-inbox-skeleton" key={item}><span /><div><i /><i /></div></div>)}
        </div> : inbox?.status === 'unsupported' && !error ? <div className="oo-inbox-state">
          <span className="oo-inbox-state-icon"><selected.Icon size={32} strokeWidth={1.5} /></span>
          <h2>消息暂未能读取</h2>
          <Button rounded inline disabled={loading} onClick={retry}>重试</Button>
        </div> : items.length > 0 && kind !== 'letters' ? <div className="oo-inbox-list oo-inbox-updates">
          {items.map(item => <NotificationCard key={item.id} {...item} compact staff={kind === 'staff'}
            unread={item.unread && !reads.isRead(item.messageId)}
            onRead={() => reads.open(item.messageId)} onOpen={open} />)}
        </div> : items.length > 0 ? <Card className="oo-inbox-card" contentWrap={false}>
          <div className="oo-inbox-list">{items.map((item) => <ConversationRow key={item.id} item={item} onOpen={open} />)}</div>
        </Card> : !error && inbox?.status === 'ready' && <div className="oo-inbox-state">
          <span className="oo-inbox-state-icon"><selected.Icon size={33} strokeWidth={1.5} /></span>
          <h2>{inbox.emptyTitle || emptyNames[kind]}</h2>
          {inbox.emptyDetail && <p>{inbox.emptyDetail}</p>}
          {!nextUrl && <Button inline rounded tonal disabled={loading} onClick={retry}>重新加载</Button>}
        </div>}
        {error?.nextPage && errorBanner}
        {!error && inbox?.status === 'ready' && nextUrl && <FeedTail rootRef={rootRef} nextUrl={nextUrl}
          enabled={active && !loading} loading={loadingMore} onLoad={loadMore} />}
      </>}
    </div>
  </section>;
}

