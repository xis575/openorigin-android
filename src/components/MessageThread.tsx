import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from 'konsta/react';
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronRight, CircleAlert, LoaderCircle, LogIn, Mail, MailOpen, Send, ShieldCheck, UserRound } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { loadMessageThread, markVisibleThreadRead, visibleThreadUnread, MessageThreadError, sendThreadMessage, verifyMessageRecipient, type MessageThreadData, type RecipientConfirmation } from '../lib/message-thread';
import { usePullRefresh } from './PullRefresh';
import './MessageThread.css';

export interface MessageThreadProps {
  path: string; user: HomeData['user']; onBack: () => void; onLogin: () => void; onOpenFull: (path: string) => void; active?: boolean;
}

function MessageAvatar({ url }: { url?: string }) {
  const [failed, setFailed] = useState<string>();
  return <span className="oo-thread-avatar" aria-hidden="true">{url && failed !== url
    ? <img src={url} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(url)} />
    : <UserRound size={19} />}</span>;
}

export default function MessageThread({ path, user, onBack, onLogin, onOpenFull, active = true }: MessageThreadProps) {
  const [currentPath, setCurrentPath] = useState(path);
  const [thread, setThread] = useState<MessageThreadData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [body, setBody] = useState('');
  const [uid, setUid] = useState('');
  const [confirmation, setConfirmation] = useState<RecipientConfirmation | null>(null);
  const [busy, setBusy] = useState<'verify' | 'send' | 'read' | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [notice, setNotice] = useState('');
  const [leave, setLeave] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const recipientInput = useRef<HTMLInputElement>(null);
  const [visibleUnread, setVisibleUnread] = useState(0);
  const hasUnread = thread?.status === 'ready' && thread.read.enabled && thread.messages.some(message => !message.mine && message.unread);
  const actionController = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const uidEdited = useRef(false);
  const initialUid = useRef('');
  const scrollToLatest = useRef(true);
  const draftOwner = useRef(user?.profileUrl || '');
  const hasDraft = body.length > 0 || (uidEdited.current && uid !== initialUid.current);

  function requestBack() {
    if (!active || screen.current?.closest('[inert],[aria-hidden="true"]')) return;
    if (inFlight.current || busy) { setActionError('当前操作尚未确认，请等待结果后再返回。'); return; }
    if (leave) { setLeave(false); return; }
    if (hasDraft) setLeave(true); else onBack();
  }

  useEffect(() => {
    const back = (event: Event) => {
      if (!active || screen.current?.closest('[inert],[aria-hidden="true"]')) return;
      if (!hasDraft && !busy && !inFlight.current && !leave) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      requestBack();
    };
    window.addEventListener('openorigin:back', back, true);
    return () => window.removeEventListener('openorigin:back', back, true);
  }, [active, hasDraft, busy, leave, onBack]);

  useEffect(() => {
    setCurrentPath(path); setBody(''); setUid(''); setConfirmation(null); setNotice(''); setLeave(false);
    uidEdited.current = false; initialUid.current = ''; scrollToLatest.current = true;
  }, [path]);

  useEffect(() => {
    const identity = user?.profileUrl;
    if (!identity) return;
    if (draftOwner.current && draftOwner.current !== identity) {
      setBody(''); setUid(''); setConfirmation(null); setNotice(''); setLeave(false);
      uidEdited.current = false; initialUid.current = ''; scrollToLatest.current = true;
    }
    // A temporary login overlay must not discard the same account's draft.
    draftOwner.current = identity;
  }, [user?.profileUrl]);

  useLayoutEffect(() => {
    setThread(null);
    setLoadError('');
    setLoading(Boolean(user));
  }, [currentPath, user?.profileUrl]);

  useEffect(() => {
    const controller = new AbortController();
    const current = ++generation.current;
    setLoadError(''); setActionError(''); setConfirmation(null); setNeedsReload(false); setCooldown(0);
    if (!user) { setLoading(false); return () => controller.abort(); }
    setLoading(true);
    loadMessageThread(currentPath, controller.signal).then((result) => {
      if (controller.signal.aborted || generation.current !== current) return;
      setThread(result);
      if (!uidEdited.current) { initialUid.current = result.recipient.uid; setUid(result.recipient.uid); }
    }).catch((error) => {
      if (controller.signal.aborted) return;
      if (error instanceof MessageThreadError && error.code !== 'network') setThread(null);
      setLoadError(error instanceof Error ? error.message : '会话暂未能加载。');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); actionController.current?.abort(); };
  }, [currentPath, revision, user?.profileUrl]);

  useEffect(() => {
    if (!thread || loading || !scrollToLatest.current) return;
    const frame = requestAnimationFrame(() => {
      if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
      scrollToLatest.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [thread, loading]);

  useEffect(() => {
    const resume = () => { if (!inFlight.current) setRevision((value) => value + 1); };
    window.addEventListener('openorigin:resume', resume);
    return () => window.removeEventListener('openorigin:resume', resume);
  }, []);

  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Give the conversation the space back when the keyboard opens. The
  // textarea grows only up to the CSS limit, then scrolls internally.
  useLayoutEffect(() => {
    const input = editor.current;
    if (!input) return;
    const fit = () => {
      const previous = input.scrollTop;
      input.style.height = 'auto';
      input.style.height = (input.scrollHeight + 2) + 'px';
      input.scrollTop = previous;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [body, thread, confirmation]);

  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!active || !thread || !pane || !hasUnread) { setVisibleUnread(0); return; }
    const measure = () => setVisibleUnread(visibleThreadUnread(thread, pane).length);
    measure();
    pane.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(pane);
    return () => {
      pane.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [thread, active, hasUnread]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  async function run<T>(kind: NonNullable<typeof busy>, work: (signal: AbortSignal) => Promise<T>, success: (result: T) => void) {
    if (!user) { onLogin(); return; }
    if (!active || leave || inFlight.current || needsReload || cooldown > 0 || loading || loadError || !thread) return;
    inFlight.current = true;
    setBusy(kind); setActionError(''); setNotice('');
    const controller = new AbortController();
    actionController.current = controller;
    const current = generation.current;
    try {
      const result = await work(controller.signal);
      if (!controller.signal.aborted && generation.current === current) { setActionError(''); success(result); }
    } catch (error) {
      if (controller.signal.aborted || generation.current !== current) return;
      setActionError(error instanceof Error ? error.message : '操作结果尚未确认，请保留输入后核对。');
      if (error instanceof MessageThreadError) {
        setNeedsReload(error.requiresReload);
        if (error.retryAfter) setCooldown(error.retryAfter);
        if (error.code === 'login_required') onLogin();
      }
    } finally {
      inFlight.current = false;
      if (actionController.current === controller) actionController.current = null;
      setBusy(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!thread || !thread.send.enabled || submitDisabled) return;
    if (thread.recipient.mode === 'uid' && !confirmation) {
      void run('verify', (signal) => verifyMessageRecipient(thread, uid, signal), setConfirmation);
      return;
    }
    void run('send', (signal) => sendThreadMessage(thread, { body, uid, ...(confirmation ? { confirmation } : {}) }, signal), (result) => {
      setBody(''); setConfirmation(null); setNotice(result.message);
      uidEdited.current = false; initialUid.current = uid;
      scrollToLatest.current = true;
      setCurrentPath(result.location); setRevision((value) => value + 1);
    });
  }

  function readVisible() {
    if (!thread || !viewport.current) return;
    const container = viewport.current;
    if (!visibleUnread || !visibleThreadUnread(thread, container).length) {
      container.querySelector<HTMLElement>('[data-thread-unread]')?.scrollIntoView?.({ block: 'center' });
      return;
    }
    void run('read', (signal) => markVisibleThreadRead(thread, container, signal), (result) => {
      setThread(result.context); setNotice('当前可见消息已标为已读');
    });
  }

  const guest = !user || thread?.status === 'guest';
  const count = Array.from(body).length;
  const maximum = thread?.send.maxLength || 2000;
  const checking = thread?.recipient.mode === 'uid' && !confirmation;
  const disabled = !active || leave || Boolean(busy || loadError) || needsReload || cooldown > 0 || loading;
  const submitDisabled = disabled || (checking ? !uid.trim() : !body.trim() || count > maximum);
  const retry = () => { if (!inFlight.current && !loading) setRevision(value => value + 1); };
  const pull = usePullRefresh({
    enabled: active && !guest && !busy && !leave,
    refreshing: loading && Boolean(thread),
    onRefresh: retry,
  });
  const showOtherActions = thread?.status === 'ready' && (!thread.send.enabled || (thread.historyUnavailable && thread.recipient.mode !== 'uid') || (!thread.read.enabled && thread.messages.some(message => message.unread && !message.mine)));

  return <section className="oo-thread" ref={screen} aria-label="私信会话">
    <header className="oo-thread-toolbar">
      <button type="button" aria-label="返回消息" onClick={requestBack}><ArrowLeft size={23} /></button>
      <div><strong>{thread?.title || '私信会话'}</strong>
        {thread?.recipient.mode === 'fixed' && thread.recipient.uid && <small>UID {thread.recipient.uid}</small>}
      </div>
      {hasUnread && <span className="oo-thread-read-tools">
        <button type="button" disabled={disabled} onClick={readVisible}
          aria-label={visibleUnread ? '将当前可见消息标为已读' : '定位第一条未读私信'}>
          {busy === 'read' ? <LoaderCircle size={16} className="oo-spin" /> : visibleUnread ? <CheckCheck size={16} /> : <MailOpen size={16} />}
          {busy === 'read' ? '核对中' : visibleUnread ? '标为已读' : '查看未读'}
        </button>
      </span>}
    </header>
    {guest ? <div className="oo-thread-state"><LogIn size={37} strokeWidth={1.5} /><h1>登录后查看私信</h1><p>使用社区账号继续会话。</p><Button rounded inline onClick={onLogin}>登录账号<ArrowRight size={17} /></Button></div> : <>
      <div ref={viewport} {...pull.bindings} className="oo-thread-history" data-thread-path={thread?.sourcePath} aria-label="私信记录" aria-busy={loading}>
        {pull.indicator}
        {loading && !thread ? <div className="oo-thread-loading" role="status"><LoaderCircle size={24} className="oo-spin" /><span>正在加载会话</span></div> : !thread || thread.status === 'unsupported' ? <div className="oo-thread-state" role="alert">
          <Mail size={36} strokeWidth={1.5} /><h1>会话暂未能读取</h1>
          <p>{loadError || '消息或收件人信息暂时不可用。'}</p>
          <Button rounded tonal onClick={() => onOpenFull(currentPath)}>其他可用操作<ArrowRight size={17} /></Button>
          <Button inline rounded disabled={loading} onClick={retry}>重试</Button>
        </div> : <>
          {thread.historyLinks.length > 0 && <nav className="oo-thread-paging" aria-label="会话记录分页">{thread.historyLinks.map((link) => <button type="button" key={link.path} disabled={Boolean(busy) || loading} onClick={() => { scrollToLatest.current = false; setCurrentPath(link.path); }}>{link.label}<ChevronRight size={14} /></button>)}</nav>}
          {thread.historyUnavailable && <div className="oo-thread-history-hint"><p>
            {thread.recipient.mode !== 'uid' ? '部分历史记录暂未能读取。' : confirmation
              ? '请核对收件人信息，确认无误后再发送。' : '填写对方 UID，核验身份后开始私信。'}
          </p></div>}
          {thread.emptyText && <p className="oo-thread-empty">{thread.emptyText}</p>}
          {!loadError && !actionError && (thread.emptyText || (thread.historyUnavailable && thread.recipient.mode !== 'uid')) &&
            <div className="oo-thread-paging"><button type="button" disabled={Boolean(busy) || loading} onClick={retry}>重新加载</button></div>}
          {thread.messages.map((message) => <article key={message.id} data-thread-message-id={message.id} data-thread-unread={message.unread && !message.mine ? true : undefined} className={`oo-thread-message${message.mine ? ' is-mine' : ''}`}>
            <MessageAvatar url={message.avatar} /><div><header>{message.author && <span>{message.author}</span>}{message.time && <time>{message.time}</time>}</header><p data-thread-message-body>{message.body}</p>{message.unread && !message.mine && <small>未读</small>}</div>
          </article>)}
        </>}
      </div>
      {loadError && thread?.status === 'ready' && <div className="oo-thread-error" role="alert">
        <div><CircleAlert size={17} /><p>{loadError}</p></div>
        <button type="button" onClick={retry}>重试</button>
      </div>}
      {actionError && <div className="oo-thread-error" role="alert"><div><CircleAlert size={17} /><p>{actionError}{cooldown > 0 && <span> {cooldown} 秒后可重试</span>}</p></div><button type="button" disabled={Boolean(busy)} onClick={retry}>{needsReload ? '刷新核对结果' : '重新加载会话'}</button></div>}
      {notice && <p className="oo-thread-notice" role="status"><Check size={16} />{notice}</p>}
      {thread?.status === 'ready' && <>
        {thread.send.enabled ? <form className="oo-thread-compose" aria-label="发送私信" onSubmit={submit}>
          {checking && <label className="oo-thread-uid"><span>收件人 UID</span>
            <input ref={recipientInput} aria-label="收件人 UID" inputMode="numeric" autoComplete="off" placeholder="填写对方的 UID" value={uid}
              readOnly={!thread.recipient.uidEditable} disabled={Boolean(busy)} onChange={(event) => {
                uidEdited.current = true; setUid(event.target.value);
                if (!needsReload && !cooldown) setActionError('');
              }} />
          </label>}
          {confirmation && <div className="oo-thread-recipient-confirm">
            <ShieldCheck size={19} /><div role="status"><strong>{confirmation.nickname} · UID {confirmation.uid}</strong>
              <p>注册于 {new Date(confirmation.registeredAt * 1000).toLocaleDateString('zh-CN')}{confirmation.generation > 1 ? ' · 此号码曾重新分配，请确认当前身份' : ''}</p>
            </div>
            {thread.recipient.uidEditable && <button type="button" aria-label="更改收件人" disabled={disabled} onClick={() => {
              setConfirmation(null);
              requestAnimationFrame(() => { recipientInput.current?.focus(); recipientInput.current?.select(); });
            }}>更改</button>}
          </div>}
          <div className="oo-thread-input-row">
            <textarea ref={editor} aria-label="私信内容" placeholder="写下你的消息…" rows={1} value={body} disabled={Boolean(busy)}
              aria-invalid={count > maximum} onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (!submitDisabled) event.currentTarget.form?.requestSubmit();
                }
              }} />
            <Button rounded inline type="submit" disabled={submitDisabled}>
              {busy === 'verify' || busy === 'send' ? <LoaderCircle size={17} className="oo-spin" /> : checking ? <ShieldCheck size={17} /> : <Send size={17} />}
              {busy === 'verify' ? '核验中' : busy === 'send' ? '发送中' : checking ? '核验 UID' : confirmation ? '确认并发送' : '发送'}
            </Button>
          </div>
          {count > 0 && <div className="oo-thread-count" role={count > maximum ? 'alert' : undefined}>
            {count > maximum ? '超出 ' + (count - maximum) + ' 字，请删减后发送' : count + ' / ' + maximum}
          </div>}
        </form> : <div className="oo-thread-unavailable"><p>{thread.send.reason}</p></div>}
        {showOtherActions && <div className="oo-thread-unavailable"><Button rounded tonal inline onClick={() => onOpenFull(currentPath)}>其他可用操作<ArrowRight size={16} /></Button></div>}
      </>}
    </>}
    {leave && <div className="oo-thread-leave-shade"><section role="alertdialog" aria-modal="true" aria-labelledby="oo-thread-leave-title" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setLeave(false); }
      if (event.key === 'Tab') {
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
        const target = event.shiftKey && document.activeElement === buttons[0] ? buttons.at(-1) : !event.shiftKey && document.activeElement === buttons.at(-1) ? buttons[0] : null;
        if (target) { event.preventDefault(); target.focus(); }
      }
    }}><h2 id="oo-thread-leave-title">放弃未发送的内容？</h2><p>尚未发送的消息和收件人输入会丢失。</p><div><button type="button" autoFocus onClick={() => setLeave(false)}>继续编辑</button><button type="button" disabled={Boolean(busy)} onClick={() => { if (inFlight.current) return; setBody(''); setUid(initialUid.current); uidEdited.current = false; setConfirmation(null); setLeave(false); onBack(); }}>放弃并返回</button></div></section></div>}
  </section>;
}

