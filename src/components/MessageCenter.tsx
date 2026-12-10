import { useEffect, useRef, useState } from 'react';
import { Button, Card } from 'konsta/react';
import { ArrowDown, ArrowRight, Bell, ChevronRight, CircleAlert, LoaderCircle, LogIn, Mail, MessageCircle, RefreshCw, ShieldCheck, SquarePen } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { loadMessageInbox, messageRoutes, type InboxMessage, type MessageInbox, type MessageKind } from '../lib/messages';
import { openForumPage, openAppPage } from '../lib/native';
import './MessageCenter.css';

interface MessageCenterProps {
  user: HomeData['user'];
  onLogin: () => void;
  initialKind?: MessageKind;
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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '消息加载失败，请稍后重试。';
}

function MessageRow({ item, kind, onOpen }: { item: InboxMessage; kind: MessageKind; onOpen: (href: string) => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  const Icon = kind === 'letters' ? MessageCircle : kind === 'staff' ? ShieldCheck : Bell;
  return <button className={`oo-inbox-row${item.unread ? ' is-unread' : ''}`} type="button" onClick={() => onOpen(item.href)}>
    <span className="oo-inbox-avatar" aria-hidden="true">{item.avatar && !imageFailed ? <img src={item.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} /> : kind === 'letters' ? item.title.slice(0, 1) : <Icon size={21} strokeWidth={1.7} />}</span>
    <span className="oo-inbox-row-body"><span className="oo-inbox-row-heading"><strong>{item.title}</strong>{item.time && <time>{item.time}</time>}</span>{item.body && <span className="oo-inbox-preview">{item.body}</span>}<span className="oo-inbox-row-meta">{item.author && kind !== 'letters' && <span>{item.author}</span>}{item.unread && <span className="oo-inbox-unread"><span />{item.unreadLabel || '未读'}</span>}</span></span>
    <ChevronRight size={17} className="oo-inbox-chevron" aria-hidden="true" />
  </button>;
}

export default function MessageCenter({ user, onLogin, onOpenThread, onKindChange, initialKind = 'notifications' }: MessageCenterProps) {
  const [kind, setKind] = useState<MessageKind>(initialKind);
  useEffect(() => setKind(initialKind), [initialKind]);
  const [revision, setRevision] = useState(0);
  const [inbox, setInbox] = useState<MessageInbox | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const moreController = useRef<AbortController | null>(null);
  const open = onOpenThread || openForumPage;
  const compose = () => onOpenThread ? onOpenThread(messageRoutes.letters) : openAppPage(messageRoutes.letters);

  useEffect(() => {
    const controller = new AbortController();
    moreController.current?.abort();
    setInbox(null);
    setError('');
    setLoadingMore(false);
    if (!user) { setLoading(false); return () => controller.abort(); }
    setLoading(true);
    loadMessageInbox(kind, controller.signal).then(setInbox).catch((reason) => {
      if (!controller.signal.aborted) setError(errorText(reason));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, user?.profileUrl, revision]);

  useEffect(() => {
    const resume = () => setRevision((value) => value + 1);
    window.addEventListener('openorigin:resume', resume);
    return () => { window.removeEventListener('openorigin:resume', resume); moreController.current?.abort(); };
  }, []);

  async function loadMore() {
    if (!inbox?.nextUrl || loadingMore) return;
    const controller = new AbortController();
    moreController.current = controller;
    setLoadingMore(true);
    setError('');
    try {
      const result = await loadMessageInbox(kind, controller.signal, inbox.nextUrl);
      if (controller.signal.aborted) return;
      if (result.status !== 'ready') { setInbox(result); return; }
      setInbox((previous) => {
        const existing = new Set(previous?.items.map((item) => item.id));
        return { ...result, items: [...(previous?.items || []), ...result.items.filter((item) => !existing.has(item.id))] };
      });
    } catch (reason) {
      if (!controller.signal.aborted) setError(errorText(reason));
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  const guest = !user || inbox?.status === 'guest';
  const active = kinds.find((item) => item.id === kind)!;

  return <section className="oo-inbox" aria-label="消息中心">
    <header className="oo-inbox-heading"><div><h1>消息中心</h1><p>回复、私信与社区通知</p></div>{user && <Button clear inline className="oo-inbox-refresh" aria-label="刷新消息" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={20} className={loading ? 'oo-spin' : ''} /></Button>}</header>
    <div className="oo-inbox-tabs" role="tablist" aria-label="消息类型">{kinds.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" id={`inbox-tab-${id}`} aria-selected={kind === id} aria-controls="inbox-content" className={kind === id ? 'is-active' : ''} onClick={() => { setKind(id); onKindChange?.(id); }}><Icon size={17} /><span>{label}</span></button>)}</div>

    <div id="inbox-content" role="tabpanel" aria-labelledby={`inbox-tab-${kind}`} aria-busy={loading}>
      {guest ? <div className="oo-inbox-state"><span className="oo-inbox-state-icon"><Bell size={35} strokeWidth={1.5} /></span><h2>{user ? '请重新登录后查看消息' : '让每一次交流都有回声'}</h2><p>{user ? '当前登录状态已失效，重新登录即可继续。' : '登录 openorigin，接收回复、私信和站务消息。'}</p><Button rounded large onClick={onLogin}><LogIn size={18} />登录账号<ArrowRight size={18} /></Button></div> : <>
        {error && <div className="oo-inbox-error" role="alert"><CircleAlert size={18} /><span>{error}</span><button type="button" onClick={() => setRevision((value) => value + 1)}>重试</button></div>}
        {loading || (!inbox && !error) ? <div className="oo-inbox-skeletons" role="status" aria-label="正在加载消息">{[0, 1, 2, 3].map((item) => <div className="oo-inbox-skeleton" key={item}><span /><div><i /><i /></div></div>)}</div> : inbox?.status === 'unsupported' ? <div className="oo-inbox-state"><span className="oo-inbox-state-icon"><active.Icon size={32} strokeWidth={1.5} /></span><h2>消息暂未能读取</h2><p>可以刷新重试，或查看其他可用操作。</p><Button rounded tonal onClick={() => openAppPage(messageRoutes[kind])}>其他可用操作<ArrowRight size={18} /></Button></div> : inbox?.status === 'ready' && inbox.items.length > 0 ? <Card className="oo-inbox-card" contentWrap={false}><div className="oo-inbox-list">{inbox.items.map((item) => <MessageRow key={item.id} item={item} kind={kind} onOpen={open} />)}</div></Card> : !error && inbox?.status === 'ready' && <div className="oo-inbox-state"><span className="oo-inbox-state-icon"><active.Icon size={33} strokeWidth={1.5} /></span><h2>{inbox.emptyTitle || emptyNames[kind]}</h2><p>{inbox.emptyDetail || (kind === 'letters' ? '与社区里的同行者聊聊新的发现。' : '有新的社区消息时，会显示在这里。')}</p></div>}
        {!loading && inbox?.nextUrl && <Button rounded tonal onClick={loadMore} disabled={loadingMore} className="oo-inbox-load-more">{loadingMore ? <LoaderCircle className="oo-spin" size={17} /> : <ArrowDown size={17} />}{loadingMore ? '加载中' : '加载更多'}</Button>}
        {kind === 'letters' && <div className="oo-inbox-tools"><Button rounded tonal onClick={compose}><SquarePen size={17} />发私信</Button></div>}
      </>}
    </div>
  </section>;
}

