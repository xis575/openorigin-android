import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ChangeEvent } from 'react';
import { Button } from 'konsta/react';
import { ArrowLeft, ArrowRight, ArrowUp, Link2, Bookmark, Check, PencilLine, ChevronRight, CircleAlert, Coins, Download, FileText, ThumbsUp, ImagePlus, LoaderCircle, LockKeyhole, LogIn, MessageCircle, MoreVertical, RefreshCw, Send, Share2, Star, UserRound, X } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { FORUM_ORIGIN, copyText, forumUrl, openForumPage, openAppPage, shareForumPage, showContentLink, downloadForumFile } from '../lib/native';
import { loadPost, type ReaderPost, type ReaderReply } from '../lib/post';
import { CommunityActionError, loadTopicActionContext, mergeDiscussionReplyTargets, performTopicAction, addTopicReplyImages, uploadTopicReplyImage, removeTopicReplyImage, retainTopicReplyImages, replyImagesUseDifferentDraft, type TopicReplyImage, type TopicAction, type TopicActionContext, type TopicActionFields } from '../lib/community-actions';
import { useUiText } from '../lib/ui-language';
import FeedTail from './FeedTail';
import ReplyReport from './ReplyReport';
import { useQuietRefresh } from '../lib/use-quiet-refresh';
import { useMarkTopicRead } from '../lib/visited';
import './PostReader.css';
import { ReaderAvatar, ReplyThread, groupReplies } from './ReplyThread';
import { toggleReplyReaction } from '../lib/reply-reaction';
import { ReadingTools, ReplyShareSheet, ImageViewer, readerGallery, type ReaderGallery } from './ReaderTools';
import CoinPanel from './CoinPanel';
import ZipUnlockDialog from './ZipUnlockDialog';
import { CoinError, submitZipUnlock, type CoinContext, type ZipUnlockContext } from '../lib/coins';

interface PostReaderProps { path: string; user: HomeData['user']; active?: boolean; online?: boolean; onBack: () => void; onLogin: () => void }

export default function PostReader({ path, user, active = true, online = true, onBack, onLogin }: PostReaderProps) {
  const { t } = useUiText();
  const [post, setPost] = useState<ReaderPost | null>(null);
  const loadedFor = useRef<string | undefined>(undefined);
  useMarkTopicRead(active && loadedFor.current === user?.profileUrl && post?.status === 'ready' &&
    !post.gate && !post.bodyOmitted && post.html?.trim() ? post.id : undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [reporting, setReporting] = useState<ReaderReply | null>(null);
  const [reported, setReported] = useState<Set<string>>(() => new Set());
  const [menuOpen, setMenuOpen] = useState<boolean | ReaderReply | ReaderGallery>(false);
  const [bodyCollapsed, setBodyCollapsed] = useState(false);
  const [authorOnly, setAuthorOnly] = useState(false);
  const [highlight, setHighlight] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const threads = useMemo(() => groupReplies(post?.replies || []), [post?.replies]);
  const reactionRequests = useRef(new Map<string, AbortController>());
  const [reacting, setReacting] = useState<Set<string>>(() => new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  const [repliesError, setRepliesError] = useState('');
  const [repliesNeedLogin, setRepliesNeedLogin] = useState(false);
  const [toast, setToast] = useState('');
  const [reactionError, setReactionError] = useState('');
  const [actionContext, setActionContext] = useState<TopicActionContext | null>(null);
  const [contextLoading, setContextLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<TopicAction | null>(null);
  const [actionError, setActionError] = useState('');
  const [needsReload, setNeedsReload] = useState(false);
  const [retryAfter, setRetryAfter] = useState(0);
  const [panel, setPanel] = useState<'reply' | 'rate' | null>(null);
  const [coinContext, setCoinContext] = useState<CoinContext | null>(null);
  const [coinModal, setCoinModal] = useState(false);
  const [coinBusy, setCoinBusy] = useState(false);
  const [zipDialog, setZipDialog] = useState<ZipUnlockContext | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyTarget, setReplyTarget] = useState('');
  const [selectedScore, setSelectedScore] = useState(0);
  const [replyImages, setReplyImages] = useState<TopicReplyImage[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [leave, setLeave] = useState(false);
  const [discardImages, setDiscardImages] = useState(false);
  const [imagesDetached, setImagesDetached] = useState(false);
  const [canDiscardImages, setCanDiscardImages] = useState(false);
  const leaveDestination = useRef<{ path: string; mode?: string } | null>(null);
  const allowNavigation = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const imagePreviews = useRef(new Map<string, string>());
  const imageContext = useRef<TopicActionContext | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const readingRef = useRef<HTMLDivElement>(null);
  const repliesRef = useRef<HTMLElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftCaret = useRef<{ start: number; end: number; direction: 'forward' | 'backward' | 'none'; scrollTop: number } | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closing = useRef<Animation | null>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const lastDiscussionPage = useRef(path);
  const moreController = useRef<AbortController | null>(null);
  const actionController = useRef<AbortController | null>(null);
  const actionInFlight = useRef(false);
  const actionContextRef = useRef<TopicActionContext | null>(null);
  const generation = useRef(0);
  const pendingReplyAnchor = useRef('');
  const appliedReplyAnchor = useRef('');
  const draftOwner = useRef(user?.profileUrl || '');
  const hasDraft = Boolean(replyText.trim() || replyImages.length);
  const draftRef = useRef(false); draftRef.current = hasDraft;
  const busyRef = useRef(false); busyRef.current = Boolean(actionBusy) || imageBusy || coinBusy || zipBusy;

  function applyActionContext(context: TopicActionContext | null) { actionContextRef.current = context; setActionContext(context); }

  // The scroll viewport extends behind the glass. Reserve the dock's real size
  // at the end, including keyboard reflow, attachments and the bottom safe area.
  useLayoutEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    function measure() {
      if (dock?.offsetHeight) dock.parentElement?.style.setProperty('--oo-dock-height', dock.offsetHeight + 'px');
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => () => {
    closing.current?.cancel();
    closing.current = null;
  }, [panel, path, user?.profileUrl]);

  function focusReply() {
    const input = textareaRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const caret = draftCaret.current;
    if (caret) {
      input.setSelectionRange(caret.start, caret.end, caret.direction);
      input.scrollTop = caret.scrollTop;
      draftCaret.current = null;
    }
  }

  function showPanel(next: 'reply' | 'rate') {
    if (closing.current && panelRef.current) {
      closing.current.cancel();
      closing.current = null;
      panelRef.current.inert = false;
    }
    if (next === 'reply' && panel === next) focusReply();
    setPanel(next);
  }

  function dismissPanel() {
    const el = panelRef.current;
    if (closing.current) return;
    const input = textareaRef.current;
    if (input && hasDraft) {
      draftCaret.current = { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection, scrollTop: input.scrollTop };
    }
    if (!el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPanel(null);
      return;
    }
    const style = getComputedStyle(el);
    const exit = el.animate([
      { opacity: style.opacity, transform: style.transform },
      { opacity: 0, transform: 'translateY(32px)' },
    ], { duration: 170, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    el.inert = true;
    closing.current = exit;
    exit.onfinish = () => {
      if (closing.current === exit && panelRef.current === el) setPanel(null);
    };
  }

  function requestBack() {
    if (busyRef.current) return;
    if (zipDialog) { setZipDialog(null); return; }
    if (menuOpen) { setMenuOpen(false); return; }
    // Back dismisses the open surface. Only leaving the post risks losing a draft.
    if (panel) dismissPanel();
    else if (hasDraft) { leaveDestination.current = null; setLeave(true); }
    else onBack();
  }
  function reloadReader() {
    if (busyRef.current || loading) return;
    setRevision(value => value + 1);
  }

  useEffect(() => {
    const guard = (event: Event) => {
      if (!active || !draftRef.current || allowNavigation.current) return;
      const detail = (event as CustomEvent<{ path: string; mode?: string }>).detail;
      if (new URL(detail.path, FORUM_ORIGIN).pathname === '/login') return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (busyRef.current) return;
      leaveDestination.current = detail; setLeave(true);
    };
    const back = (event: Event) => {
      if (!active) return;
      if (!hasDraft && !busyRef.current && !menuOpen && !panel && !leave && !discardImages) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      if (discardImages) setDiscardImages(false); else if (leave) setLeave(false); else requestBack();
    };
    window.addEventListener('openorigin:navigate', guard, true);
    window.addEventListener('openorigin:back', back);
    return () => { window.removeEventListener('openorigin:navigate', guard, true); window.removeEventListener('openorigin:back', back); };
  }, [active, hasDraft, menuOpen, panel, leave, discardImages]);

  useEffect(() => () => imagePreviews.current.forEach(url => URL.revokeObjectURL(url)), []);

  useEffect(() => {
    draftCaret.current = null;
    setReplyText(''); setReplyTarget(''); setPanel(null); setToast(''); setZipDialog(null); setCoinContext(null);
    pendingReplyAnchor.current = '';
  }, [path]);

  useEffect(() => {
    const identity = user?.profileUrl;
    if (!identity) return;
    if (draftOwner.current && draftOwner.current !== identity) {
      actionController.current?.abort(); actionController.current = null; actionInFlight.current = false;
      setActionBusy(null); setImageBusy(false); setCoinBusy(false); setZipBusy(false);
      draftCaret.current = null;
      setReplyText(''); setReplyTarget(''); setSelectedScore(0); setPanel(null); setToast('');
      setCoinModal(false); setLeave(false); setDiscardImages(false); setImagesDetached(false); setCanDiscardImages(false);
      leaveDestination.current = null; pendingReplyAnchor.current = ''; draftRef.current = false; busyRef.current = false;
      imagePreviews.current.forEach(url => URL.revokeObjectURL(url)); imagePreviews.current.clear(); imageContext.current = null; setReplyImages([]);
    }
    draftOwner.current = identity;
  }, [user?.profileUrl]);

  // Keep the current article visible during a recheck, never across readers.
  useLayoutEffect(() => {
    setPost(null);
    setReporting(null); setReported(new Set());
    setLoading(true);
    appliedReplyAnchor.current = '';
    contentRef.current?.scrollTo({ top: 0 });
  }, [path, user?.profileUrl]);

  useEffect(() => {
    const controller = new AbortController();
    const currentGeneration = ++generation.current;
    actionController.current?.abort(); actionController.current = null; actionInFlight.current = false;
    setActionBusy(null); setImageBusy(false);
    moreController.current?.abort();
    moreController.current = null;
    setRepliesError(''); setRepliesNeedLogin(false);
    setLoading(true); setLoadingMore(false); setError(''); setMenuOpen(false);
    setBodyCollapsed(false); setAuthorOnly(false); setHighlight('');
    setExpanded(new Set()); setReacting(new Set()); setReactionError('');
    setZipDialog(null); setCoinContext(null);
    applyActionContext(null); setContextLoading(true); setActionError(''); setNeedsReload(false); setRetryAfter(0);
    const applyActions = (result: TopicActionContext) => {
      if (!controller.signal.aborted && generation.current === currentGeneration) {
        if (imageContext.current && !retainTopicReplyImages(imageContext.current, result)) {
          setNeedsReload(true); setActionError('服务器图片草稿已变化。文字仍保留，请核对最新讨论；可以清除本地待发图片后重新选择。');
          setImagesDetached(true);
          setCanDiscardImages(replyImagesUseDifferentDraft(imageContext.current, result));
        } else { imageContext.current = result; setImagesDetached(false); setCanDiscardImages(false); }
        applyActionContext(result);
      }
    };
    loadPost(path, controller.signal).then(async (result) => {
      if (controller.signal.aborted) return;
      loadedFor.current = user?.profileUrl;
      lastDiscussionPage.current = path;
      setPost(result); setCoinContext(result.coinContext || null);
      try { applyActions(result.actionContext || await loadTopicActionContext(path, controller.signal)); }
      catch (reason) { if (!controller.signal.aborted) setActionError(reason instanceof Error ? reason.message : '互动状态暂未加载。'); }
      finally { if (!controller.signal.aborted) setContextLoading(false); }
    }).catch((reason) => {
      if (!controller.signal.aborted) { appliedReplyAnchor.current = ''; setPost(null); setError(reason instanceof Error ? reason.message : '帖子加载失败，请稍后重试。'); setContextLoading(false); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => {
      controller.abort(); actionController.current?.abort(); moreController.current?.abort();
      reactionRequests.current.forEach(request => request.abort());
      reactionRequests.current.clear();
    };
  }, [path, revision, user?.profileUrl]);

  useEffect(() => {
    const body = readingRef.current;
    const eligible = active && !bodyCollapsed && !loading && post?.status === 'ready' && !post.gate && Boolean(post.readingTopicId) && !menuOpen && !reporting && !panel && !leave && !coinModal && !zipDialog;
    const publish = (visible: boolean) => window.dispatchEvent(new CustomEvent('openorigin:reading', { detail: { topicId: eligible ? post?.readingTopicId : null, visible: eligible && visible } }));
    if (!eligible || !body) { publish(false); return; }
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(entries => publish(entries.some(entry => entry.isIntersecting && entry.intersectionRect.height > 0)), { root: contentRef.current });
      observer.observe(body);
      return () => { observer.disconnect(); publish(false); };
    }
    const measure = () => { const rect = body.getBoundingClientRect(), viewport = contentRef.current?.getBoundingClientRect(); publish(Boolean(viewport && rect.bottom > viewport.top && rect.top < viewport.bottom && rect.width > 0)); };
    measure(); contentRef.current?.addEventListener('scroll', measure, { passive: true }); window.addEventListener('resize', measure);
    const viewport = contentRef.current;
    return () => { viewport?.removeEventListener('scroll', measure); window.removeEventListener('resize', measure); publish(false); };
  }, [active, loading, post?.status, post?.gate, post?.readingTopicId, post?.html, bodyCollapsed, menuOpen, reporting, panel, leave, coinModal, zipDialog]);

  // Android also resumes after sharing or picking a file. Preserve the reading
  // position and paged replies, but recheck gates and pending payment dialogs.
  const recheckOnResume = active && !loading && (post?.status !== 'ready' || Boolean(post.gate || coinModal || zipDialog));
  useEffect(() => {
    if (!recheckOnResume) return;
    const resume = () => { if (!actionInFlight.current && !draftRef.current && !busyRef.current) setRevision((value) => value + 1); };
    window.addEventListener('openorigin:resume', resume);
    return () => window.removeEventListener('openorigin:resume', resume);
  }, [recheckOnResume]);

  useEffect(() => {
    if (!post || loading) return;
    const hash = pendingReplyAnchor.current || new URL(path, FORUM_ORIGIN).hash.slice(1);
    if (!hash) return;
    let name = hash;
    try { name = decodeURIComponent(hash); } catch { /* Preserve malformed fragments as literal text. */ }
    if (!pendingReplyAnchor.current && appliedReplyAnchor.current === name) return;
    // A deep link can point to a child outside the two-line preview.
    const owner = threads.find(thread => thread.children.some(child => child.id === name));
    if (owner && !expanded.has(owner.root.id)) {
      setExpanded(current => new Set(current).add(owner.root.id));
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (name === 'post-comments' && repliesRef.current) { repliesRef.current.scrollIntoView({ block: 'start' }); appliedReplyAnchor.current = name; pendingReplyAnchor.current = ''; return; }
      const anchor = Array.from(contentRef.current?.querySelectorAll('[data-reply-anchor], [data-reader-anchor]') || []).find((node) => node.getAttribute('data-reply-anchor') === name || node.getAttribute('data-reader-anchor') === name);
      anchor?.scrollIntoView({ block: 'start' });
      if (anchor) {
        if (anchor.hasAttribute('data-reply-anchor')) setHighlight(name);
        appliedReplyAnchor.current = name; pendingReplyAnchor.current = '';
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [post, loading, path, expanded, threads, authorOnly]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(''), 2400);
    return () => clearTimeout(timer);
  }, [highlight]);

  useEffect(() => {
    if (!reactionError) return;
    const timer = window.setTimeout(() => setReactionError(''), 3400);
    return () => clearTimeout(timer);
  }, [reactionError]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (retryAfter <= 0) return;
    const timer = window.setTimeout(() => setRetryAfter((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [retryAfter]);

  useEffect(() => {
    if (panel !== 'reply') return;
    const frame = requestAnimationFrame(focusReply);
    return () => cancelAnimationFrame(frame);
  }, [panel]);

  async function richClick(event: MouseEvent<HTMLElement>) {
    const target = event.target as Element;
    if (target.closest('img')) {
      const gallery = readerGallery(event.currentTarget, target);
      if (gallery) { event.preventDefault(); setMenuOpen(gallery); return; }
    }
    const copy = target.closest('[data-reader-copy]');
    if (copy) {
      event.preventDefault();
      const code = copy.parentElement?.querySelector('pre')?.textContent || '';
      try { await navigator.clipboard.writeText(code); setToast('代码已复制'); } catch { setToast('可长按代码选择并复制'); }
      return;
    }
    const anchor = target.closest('a[href]');
    if (!anchor) return;
    const raw = anchor.getAttribute('href')!;
    if (raw.startsWith('#')) {
      event.preventDefault();
      const element = Array.from(contentRef.current?.querySelectorAll('[id]') || []).find((node) => node.id === raw.slice(1));
      element?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    event.preventDefault();
    const url = new URL(raw, FORUM_ORIGIN);
    if (url.origin === FORUM_ORIGIN) {
      if (url.pathname === '/msg' && url.searchParams.get('id') === post?.id && /^#(?:reply|hui)-[1-9]\d*$/.test(url.hash)) {
        const id = url.hash.slice(1);
        const row = repliesRef.current?.querySelector<HTMLElement>('[data-reply-anchor="' + id + '"]');
        if (row && !row.closest('[inert]')) { row.scrollIntoView({ block: 'start' }); setHighlight(id); return; }
        if (post?.replies.some(reply => reply.id === id)) {
          pendingReplyAnchor.current = id;
          setAuthorOnly(false);
          // Changing the filter or opening a group remounts the target before scrolling.
          const owner = threads.find(thread => thread.children.some(child => child.id === id));
          if (owner) setExpanded(current => new Set(current).add(owner.root.id));
          return;
        }
      }
      if (url.pathname === '/login') onLogin();
      else if (!openZip(url.pathname + url.search)) {
        if (url.pathname === '/attachment' && url.searchParams.get('dl') === '1') downloadForumFile(url.pathname + url.search);
        else openForumPage(url.pathname + url.search + url.hash);
      }
    } else showContentLink(url.href);
  }

  function openZip(href: string): boolean {
    const requested = new URL(href, FORUM_ORIGIN);
    const context = post?.zipUnlocks?.find(item => { const candidate = new URL(item.href, FORUM_ORIGIN); return candidate.pathname === requested.pathname && candidate.search === requested.search; });
    if (!context) return false;
    if (context.status === 'login_required') onLogin();
    else if (context.unlocked && context.cost === 0) {
      void submitZipUnlock(context, { confirmed: true }).then(result => downloadForumFile(result.downloadPath, context.fileName)).catch(failure => {
        setActionError(failure instanceof Error ? failure.message : '附件下载状态已变化，请刷新核对。');
        if (failure instanceof CoinError && failure.requiresReload) setNeedsReload(true);
      });
    } else setZipDialog(context);
    return true;
  }

  const discussionActive = active && online && !loading && post?.status === 'ready' && !post.gate &&
    !menuOpen && !reporting && !coinModal && !zipDialog && !leave && !discardImages &&
    !actionBusy && !imageBusy && !coinBusy && !zipBusy;
  useEffect(() => {
    if (!discussionActive && moreController.current) {
      moreController.current.abort();
      moreController.current = null;
      setLoadingMore(false);
    }
  }, [discussionActive]);

  function applyDiscussion(next: ReaderPost, quiet: boolean) {
    if (!post || next.id !== post.id || next.status !== 'ready' || next.gate) return;
    const keys = new Set(post.replies.map(reply => reply.id));
    const additions = next.replies.filter(reply => {
      if (keys.has(reply.id)) return false;
      keys.add(reply.id);
      return true;
    });
    if (quiet && !additions.length && next.nextRepliesUrl === post.nextRepliesUrl && next.repliesNotice === post.repliesNotice) return;
    const currentActions = actionContextRef.current;
    if (additions.length && user && currentActions?.actions.reply.enabled && !actionInFlight.current) {
      try {
        if (!next.actionContext) throw new CommunityActionError('讨论权限暂未能核对。未发表输入仍保留，请刷新后重新选择回复对象。', { code: 'context_expired', requiresReload: true });
        applyActionContext(mergeDiscussionReplyTargets(currentActions, next.actionContext));
      } catch (reason) {
        // Passive refresh must not display a draft-loss warning to a reader
        // who just posted. A real conflict still blocks writes until rechecked.
        if (!(reason instanceof CommunityActionError && reason.code === 'busy')) {
          setNeedsReload(true);
          if (draftRef.current || panel === 'reply') setActionError(draftRef.current
            ? '回复条件已变化，未发送的内容已保留。' : '回复条件已变化，请刷新后继续。');
        }
      }
    }
    // Preserve the post, already rendered rows, composer and original action
    // fields. A silent read may itself reveal the start of a new page.
    setPost(previous => previous && previous.id === next.id ? {
      ...previous, replies: [...previous.replies, ...additions],
      repliesNotice: next.repliesNotice, commentsNeedLogin: next.commentsNeedLogin,
      nextRepliesUrl: next.nextRepliesUrl,
    } : previous);
  }

  async function moreReplies() {
    if (!discussionActive || !post?.nextRepliesUrl || moreController.current || busyRef.current) return;
    const controller = new AbortController();
    const currentGeneration = generation.current;
    moreController.current = controller;
    setLoadingMore(true); setRepliesError(''); setRepliesNeedLogin(false);
    try {
      const next = await loadPost(post.nextRepliesUrl, controller.signal);
      if (controller.signal.aborted || generation.current !== currentGeneration) return;
      if (next.status === 'guest' || next.commentsNeedLogin) { setRepliesError('登录状态已失效，请登录后继续加载讨论。'); setRepliesNeedLogin(true); return; }
      if (next.status !== 'ready' || next.gate || next.id !== post.id) { setRepliesError('更多讨论暂未能读取，请重试。'); return; }
      lastDiscussionPage.current = post.nextRepliesUrl;
      applyDiscussion(next, false);
    } catch (reason) {
      if (!controller.signal.aborted && generation.current === currentGeneration) setRepliesError(reason instanceof Error ? reason.message : '讨论加载失败，请稍后重试。');
    } finally {
      if (moreController.current === controller) { moreController.current = null; if (!controller.signal.aborted) setLoadingMore(false); }
    }
  }

  const liveDiscussion = discussionActive && !post?.nextRepliesUrl && !loadingMore && !repliesError && !needsReload;
  useQuietRefresh(liveDiscussion ? JSON.stringify([path, user?.profileUrl, revision]) : null, 15_000, async signal => {
    const root = contentRef.current;
    const nearEnd = () => root && root.scrollHeight - root.clientHeight - root.scrollTop <= 480;
    if (!post || !nearEnd() || moreController.current || busyRef.current) return;
    const next = await loadPost(lastDiscussionPage.current, signal);
    if (signal.aborted || busyRef.current || moreController.current || !nearEnd()) return;
    if (next.status !== 'ready' || next.id !== post.id || next.gate || (user && next.commentsNeedLogin)) return;
    applyDiscussion(next, true);
  });

  function canAct(action: TopicAction) {
    if (loading) return false;
    if (!user || actionContext?.status === 'login_required' || (actionContext && !actionContext.authenticated)) { onLogin(); return false; }
    if (actionInFlight.current || retryAfter > 0) return false;
    if (needsReload) { setActionError('请先刷新核对结果，再继续操作。'); return false; }
    if (!actionContext) { setActionError('互动状态暂未加载，请刷新后重试。'); return false; }
    if (!actionContext.actions[action].enabled) { setActionError(actionContext.actions[action].reason || '当前帖子未提供此操作。'); return false; }
    setActionError('');
    return true;
  }

  async function reactToReply(reply: ReaderReply) {
    if (!user) { onLogin(); return; }
    const pending = reactionRequests.current;
    if (!reply.reaction || pending.has(reply.id) || loadedFor.current !== user.profileUrl || interactionsDisabled) return;
    const controller = new AbortController();
    setReactionError('');
    pending.set(reply.id, controller);
    setReacting(new Set(pending.keys()));
    try {
      const reaction = await toggleReplyReaction(reply.reaction, controller.signal);
      if (controller.signal.aborted) return;
      setPost(current => current && ({
        ...current, replies: current.replies.map(item => item.reaction === reply.reaction
          ? { ...item, reaction, likes: String(reaction.count) } : item),
      }));
    } catch (error) {
      if (!controller.signal.aborted) setReactionError(error instanceof CommunityActionError ? error.message : t('点赞未确认，请刷新后再试。'));
    } finally {
      if (pending.get(reply.id) === controller) {
        pending.delete(reply.id);
        setReacting(new Set(pending.keys()));
      }
    }
  }

  function beginReply(reply?: ReaderReply) {
    // Reopening the owner's draft is local. A pending recheck blocks publishing,
    // not viewing the text or recovering attached images.
    if (!reply && hasDraft && needsReload && user && user.profileUrl === draftOwner.current && !busyRef.current) {
      if (!actionError) setActionError('请先刷新核对结果，再继续操作。');
      showPanel('reply');
      return;
    }
    if (!canAct('reply')) return;
    const target = reply && actionContext?.actions.reply.targets.find((candidate) => candidate.anchorId === reply.id);
    if (reply && !target) { setActionError('这条评论暂时无法引用，请刷新后再试。'); return; }
    // An empty, dismissed quote isn't a draft. A fresh tap on the generic
    // entry must not silently address a previous commenter.
    if (target || !hasDraft) setReplyTarget(target?.key || '');
    showPanel('reply');
  }

  async function submitAction(action: TopicAction, fields: TopicActionFields = {}) {
    if (!canAct(action) || !actionContext) return;
    actionInFlight.current = true;
    const controller = new AbortController();
    actionController.current = controller;
    const currentGeneration = generation.current;
    setActionBusy(action);
    try {
      const result = await performTopicAction(actionContext, action, fields, controller.signal);
      if (controller.signal.aborted || generation.current !== currentGeneration) return;
      applyActionContext(result.context);
      if (action === 'like' && result.count !== undefined) setPost((previous) => previous ? { ...previous, likes: String(result.count) } : previous);
      setToast(result.message);
      if (action === 'reply') {
        setReplyText(''); setReplyTarget(''); setPanel(null);
        imagePreviews.current.forEach(url => URL.revokeObjectURL(url)); imagePreviews.current.clear(); setReplyImages([]); imageContext.current = null;
        if (result.location) pendingReplyAnchor.current = new URL(result.location, FORUM_ORIGIN).hash.slice(1);
      } else if (action === 'rate') setPanel(null);
      if (result.refreshRequired) setRevision((value) => value + 1);
    } catch (reason) {
      if (generation.current !== currentGeneration || controller.signal.aborted) return;
      setActionError(reason instanceof Error ? reason.message : '操作结果暂未确认，请刷新核对。');
      if (reason instanceof CommunityActionError) {
        setNeedsReload(reason.requiresReload);
        if (reason.retryAfter) setRetryAfter(reason.retryAfter);
        if (reason.code === 'login_required') onLogin();
      }
    } finally {
      if (actionController.current === controller && generation.current === currentGeneration) {
        actionInFlight.current = false; actionController.current = null; setActionBusy(null);
      }
    }
  }

  function submitReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitAction('reply', { reply: replyText, ...(replyTarget ? { replyTarget } : {}) });
  }

  async function addImages(files: File[]) {
    if (!files.length || !actionContext || imageBusy || !canAct('reply')) return;
    const currentGeneration = generation.current;
    let controller: AbortController | null = null;
    try {
      const items = addTopicReplyImages(actionContext, files);
      imageContext.current = actionContext;
      for (let index = 0; index < items.length; index++) imagePreviews.current.set(items[index].key, URL.createObjectURL(files[index]));
      setReplyImages(previous => [...previous, ...items]);
      setImageBusy(true); actionInFlight.current = true;
      controller = new AbortController(); actionController.current = controller;
      for (const item of items) {
        try { await uploadTopicReplyImage(actionContext, item, controller.signal); }
        catch (failure) { if (!controller.signal.aborted) setActionError(failure instanceof Error ? failure.message : '图片上传尚未确认。'); }
        if (controller.signal.aborted) break;
        setReplyImages(previous => [...previous]);
      }
    } catch (failure) { if (generation.current === currentGeneration && !controller?.signal.aborted) setActionError(failure instanceof Error ? failure.message : '无法添加图片。'); }
    finally {
      if (controller && actionController.current === controller && generation.current === currentGeneration) {
        actionInFlight.current = false; setImageBusy(false); actionController.current = null;
      }
    }
  }
  async function imageAction(item: TopicReplyImage, remove: boolean) {
    const imageState = imageContext.current || actionContext;
    if (loading || !imageState || imageBusy || actionInFlight.current) return;
    setImageBusy(true); actionInFlight.current = true; setActionError('');
    const controller = new AbortController(); actionController.current = controller;
    const currentGeneration = generation.current;
    try {
      await (remove ? removeTopicReplyImage(imageState, item, controller.signal) : uploadTopicReplyImage(imageState, item, controller.signal));
      if (!controller.signal.aborted && remove) { const url = imagePreviews.current.get(item.key); if (url) URL.revokeObjectURL(url); imagePreviews.current.delete(item.key); setReplyImages(previous => previous.filter(image => image !== item)); if (replyImages.length === 1 && needsReload) { imageContext.current = null; setRevision(value => value + 1); } }
    } catch (failure) { if (!controller.signal.aborted) setActionError(failure instanceof Error ? failure.message : '图片操作尚未确认。'); }
    finally {
      if (actionController.current === controller && generation.current === currentGeneration) {
        actionInFlight.current = false; setImageBusy(false); actionController.current = null; setReplyImages(previous => [...previous]);
      }
    }
  }
  function selectImages(event: ChangeEvent<HTMLInputElement>) { const files = Array.from(event.target.files || []); event.target.value = ''; void addImages(files); }

  const refreshing = loading && post?.status === 'ready';
  const interactionsDisabled = loading || Boolean(actionBusy) || imageBusy || coinBusy || zipBusy || retryAfter > 0 || (Boolean(user) && contextLoading);
  const selectedTarget = actionContext?.actions.reply.targets.find((target) => target.key === replyTarget);
  const rating = actionContext?.actions.rate;
  const topicPath = post?.status === 'ready' ? '/msg?id=' + post.id : path;
  const canFilter = post?.replies.some(reply => reply.isAuthor) && post.replies.some(reply => !reply.isAuthor);
  const filtering = authorOnly && canFilter;
  const authorReplies = filtering ? post?.replies.filter(reply => reply.isAuthor) : undefined;
  const shownThreads = authorReplies ? groupReplies(authorReplies) : threads;
  const count = authorReplies?.length ?? post?.replies.length ?? 0;
  const countLabel = String(count) + (post?.nextRepliesUrl && !filtering ? '+' : '');

  return <section className="oo-reader" aria-label={t("帖子阅读页")}>
    <header className="oo-reader-toolbar"><button type="button" aria-label={t("返回")} disabled={Boolean(actionBusy) || imageBusy} onClick={requestBack}><ArrowLeft size={23} /></button><span>{t("帖子详情")}</span>{refreshing && <LoaderCircle size={17} className="oo-spin" role="status" aria-label={t("正在刷新")} />}<button type="button" aria-label={t("分享帖子")} onClick={() => shareForumPage(post?.title || 'openorigin 帖子', topicPath)}><Share2 size={21} /></button><button type="button" aria-label={t("更多帖子操作")} aria-expanded={menuOpen === true} onClick={() => setMenuOpen((value) => !value)}><MoreVertical size={22} /></button></header>
    {menuOpen === true && <>
      <button type="button" className="oo-reader-menu-scrim" aria-label={t("关闭更多操作")} onClick={() => setMenuOpen(false)} />
      <div className="oo-reader-menu">
        <button type="button" disabled={loading || Boolean(actionBusy) || imageBusy} onClick={() => { setMenuOpen(false); reloadReader(); }}><RefreshCw size={18} />{t("刷新帖子")}</button>
        {post?.status === 'ready' && <>
          <button type="button" onClick={() => { setMenuOpen(false); void copyText(forumUrl(topicPath)); }}><Link2 size={18}/>{t('复制帖子链接')}</button>
          <button type="button" onClick={() => { setMenuOpen(false); contentRef.current?.scrollTo({ top: 0 }); }}><ArrowUp size={18}/>{t('回到顶部')}</button>
        </>}
        <button type="button" onClick={() => { setMenuOpen(false); openAppPage(topicPath); }}><FileText size={18} />{t("更多帖子操作")}</button>
      </div>
    </>}
    {typeof menuOpen !== 'boolean' && post && ('images' in menuOpen
      ? <ImageViewer gallery={menuOpen} close={() => setMenuOpen(false)} />
      : <ReplyShareSheet reply={menuOpen} title={post.title} close={() => setMenuOpen(false)} />)}

    <div ref={contentRef} className="oo-reader-scroll" aria-busy={loading} onClickCapture={event => {
      if (refreshing) { event.preventDefault(); event.stopPropagation(); }
    }}>
      {error && <div className="oo-reader-error" role="alert"><CircleAlert size={18} /><span>{error}</span><button type="button" disabled={Boolean(actionBusy) || imageBusy} onClick={reloadReader}>{t("重试")}</button></div>}
      {loading && !refreshing ? <div className="oo-reader-loading" role="status" aria-label={t("正在加载帖子")}><div className="oo-reader-skeleton-author"><span /><div><i /><i /></div></div><div className="oo-reader-skeleton-title" />{[0, 1, 2, 3, 4, 5].map((line) => <div className="oo-reader-skeleton-line" key={line} />)}</div> : post?.status === 'guest' ? <div className="oo-reader-state"><LogIn size={36} strokeWidth={1.5} /><h1>{t("登录后继续阅读")}</h1><p>{t("此内容需要使用社区账号查看。")}</p><Button rounded inline onClick={onLogin}>{t("登录账号")}<ArrowRight size={17} /></Button></div> : post?.status === 'ready' ? <>
        <article className="oo-reader-post"><div className="oo-reader-author-row"><ReaderAvatar name={post.author} src={post.avatar} onClick={post.authorUrl ? () => openForumPage(post.authorUrl!) : undefined} /><div><button type="button" className="oo-reader-author-name" disabled={!post.authorUrl} onClick={post.authorUrl ? () => openForumPage(post.authorUrl!) : undefined}>{post.author || 'openorigin'}</button><p>{post.published}{post.views && <><span> · </span>{post.views}</>}</p></div>{post.authorLevel && <span className="oo-reader-author-level">{post.authorLevel}</span>}{post.followers && <button type="button" className="oo-reader-followers" onClick={() => openForumPage(post.followers!.href)}>{post.followers.name}<ChevronRight size={14}/></button>}</div>
          <h1>{post.title}</h1>
          {(post.category || post.tags.length > 0) && <div className="oo-reader-tags">{post.category && <button type="button" onClick={post.categoryUrl ? () => openForumPage(post.categoryUrl!) : undefined}>{post.category}<ChevronRight size={12} /></button>}{post.tags.map((tag) => <button type="button" key={tag.href} onClick={() => openForumPage(tag.href)}>#{tag.name}</button>)}</div>}
          {post.summary && <p className="oo-reader-summary">{post.summary}</p>}
          {post.html && !post.gate && <ReadingTools bodyRef={readingRef} html={post.html} collapsed={bodyCollapsed}
            onCollapse={setBodyCollapsed} onDiscuss={() => repliesRef.current?.scrollIntoView({ block: 'start' })} />}
          {post.html && <div ref={readingRef} hidden={bodyCollapsed} className="oo-reader-body" onClick={richClick} dangerouslySetInnerHTML={{ __html: post.html }} />}
          {post.bodyOmitted && <div className="oo-reader-discussion-notice"><p>{post.bodyOmitted.notice}</p><button type="button" onClick={() => openForumPage(post.bodyOmitted!.href)}>{t("查看主楼正文")}<ArrowRight size={15} /></button></div>}
          {coinContext && coinContext.status !== 'unsupported' && <CoinPanel key={path} context={coinContext} active={active && !zipDialog} onLogin={onLogin} onRefresh={reloadReader} onUpdate={setCoinContext} onWallet={() => openForumPage('/account?view=wallet')} onModalChange={setCoinModal} onBusyChange={setCoinBusy} />}
          {post.gate && <div className="oo-reader-gate"><LockKeyhole size={30} strokeWidth={1.5} /><h2>{post.gate.title}</h2><p>{post.gate.detail}</p>{post.gate.loginRequired && !user ? <Button rounded inline onClick={onLogin}>{t("登录账号")}</Button> : <Button rounded inline tonal onClick={() => openAppPage(path)}>{t("查看权限说明")}</Button>}</div>}
          {post.attachments.length > 0 && <section className="oo-reader-attachments" aria-label={t("帖子附件")}><h2>{t("附件")}</h2>{post.attachments.map((attachment) => <button className="oo-reader-attachment" disabled={loading} key={attachment.id} type="button" onClick={() => { const url = new URL(attachment.href, FORUM_ORIGIN); if (url.pathname === '/login') onLogin(); else if (!openZip(attachment.href)) { if (url.pathname === '/attachment' && url.searchParams.get('dl') === '1') downloadForumFile(attachment.href, attachment.name); else openAppPage(attachment.href); } }}><span className="oo-reader-file-icon"><FileText size={25} /></span><span><strong>{attachment.name}</strong>{attachment.detail && <small>{attachment.detail}</small>}{attachment.requiredLevel && !attachment.detail && <small>{attachment.requiredLevel}</small>}</span><Download size={20} /></button>)}</section>}
        </article>

        <section className="oo-reader-replies" ref={repliesRef} aria-label={t("帖子讨论")}>
          <header>
            <h2>{t(filtering ? '楼主评论' : '全部评论')}{count > 0 && <small>{countLabel}</small>}</h2>
            {canFilter && <button className="oo-reply-filter" type="button" aria-pressed={authorOnly} onClick={() => {
              setAuthorOnly(value => !value);
              if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                streamRef.current?.animate?.([
                  { opacity: .25, transform: 'translateY(10px)' },
                  { opacity: 1, transform: 'translateY(0)' },
                ], { duration: 230, easing: 'cubic-bezier(.2,0,0,1)' });
              }
              repliesRef.current?.scrollIntoView({ block: 'start' });
            }}>
              <UserRound size={15}/>{t(authorOnly ? '全部讨论' : '只看楼主')}
            </button>}
          </header>
          {filtering && post.nextRepliesUrl && <p className="oo-reply-limit">{t('仅筛选已加载的讨论')}</p>}
          <div ref={streamRef} className="oo-reply-stream">
            {shownThreads.map(thread => <ReplyThread key={thread.root.id} thread={thread} highlight={highlight}
              expanded={Boolean(filtering) || expanded.has(thread.root.id)}
              onToggle={() => setExpanded(current => {
                const next = new Set(current);
                if (next.has(thread.root.id)) next.delete(thread.root.id); else next.add(thread.root.id);
                return next;
              })}
              onRichClick={richClick} blocked={interactionsDisabled} reported={reported} reacting={reacting}
              onReact={reactToReply} onReply={beginReply} onShare={setMenuOpen}
              onReport={reply => { if (user && loadedFor.current === user.profileUrl) setReporting(reply); else onLogin(); }} />)}
          </div>
          {post.repliesNotice && <div className="oo-reader-discussion-notice"><p>{post.repliesNotice}</p>
            {post.commentsNeedLogin && !user && <Button rounded tonal inline onClick={onLogin}>{t("登录后参与讨论")}</Button>}
          </div>}
          {post.replies.length === 0 && !post.repliesNotice && !post.nextRepliesUrl && <div className="oo-reader-discussion-notice">
            <p>{post.gate ? t("讨论与正文使用相同的访问权限。") : t("还没有讨论，写下第一条回复吧。")}</p>
            {!post.gate && <button type="button" onClick={() => beginReply()}>{t("参与讨论")}<ArrowRight size={15} /></button>}
          </div>}
          {repliesError ? <div className="oo-reader-error" role="alert">
            <CircleAlert size={18} /><span>{repliesError}</span>
            {repliesNeedLogin ? <button type="button" onClick={onLogin}>{t("登录后继续加载")}</button>
              : <button type="button" disabled={!discussionActive || loadingMore} onClick={moreReplies}>{t("重试")}</button>}
          </div> : post.nextRepliesUrl && !post.commentsNeedLogin && !post.gate &&
            <FeedTail rootRef={contentRef} nextUrl={post.nextRepliesUrl} enabled={discussionActive && !filtering} loading={loadingMore} onLoad={moreReplies} />}
        </section>
      </> : !loading && <div className="oo-reader-state"><FileText size={35} strokeWidth={1.5} /><h1>{error ? t("帖子暂未加载") : t("在应用内继续阅读")}</h1><p>{t("可以重新读取帖子内容与当前账号可用的操作。")}</p><Button rounded tonal onClick={() => openAppPage(path)}>{t("更多帖子操作")}<ArrowRight size={17} /></Button></div>}
    </div>

    <div className="oo-reader-dock" ref={dockRef}>
      {actionError && <div className="oo-reader-action-error" role="alert"><div><CircleAlert size={17} /><p>{actionError}{retryAfter > 0 && <span> {retryAfter} 秒后可重试</span>}</p><button type="button" aria-label={t("关闭互动提示")} onClick={() => setActionError('')}><X size={17} /></button></div><footer><button type="button" disabled={Boolean(actionBusy) || imageBusy} onClick={reloadReader}><RefreshCw size={14} />{needsReload ? t("刷新核对") : t("重新加载互动")}</button></footer></div>}
      {panel && <section key={panel} ref={panelRef} className="oo-reader-action-panel" data-panel={panel} aria-label={panel === 'reply' ? t("撰写回复") : t("帖子评分")}>
        <header>
          {panel === 'reply' && replyTarget ? <div className="oo-reader-quote-target">
            <MessageCircle size={17} aria-hidden="true" />
            <span>{selectedTarget?.label || t("原回复暂未加载，请刷新或重新选择回复对象。")}</span>
            <button type="button" disabled={Boolean(actionBusy) || imageBusy} onClick={() => {
              setReplyTarget(''); textareaRef.current?.focus({ preventScroll: true });
            }}>{t("取消引用")}</button>
          </div> : <strong>{panel === 'reply' ? t("回复帖子") : t("为帖子评分")}</strong>}
          <button type="button" disabled={Boolean(actionBusy) || imageBusy} aria-label={t("收起编辑区")} onClick={dismissPanel}><X size={20} /></button>
        </header>
        {panel === 'reply' ? <form onSubmit={submitReply}>
          <div className="oo-reader-compose-fields">
            <textarea ref={textareaRef} onPaste={event => { const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/')); if (files.length) { if (!event.clipboardData.getData('text/plain')) event.preventDefault(); void addImages(files); } }} aria-label={t("回复内容")} placeholder={t("分享你的想法…")} value={replyText} onChange={(event) => setReplyText(event.target.value)} disabled={Boolean(actionBusy) || imageBusy} maxLength={actionContext?.actions.reply.maxLength} rows={4} />
            <input ref={imageInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp" onChange={selectImages} />
            {replyImages.length > 0 && <div className="oo-reader-reply-images" aria-label={t("回复图片")}>{replyImages.map(item => <article key={item.key}><img src={imagePreviews.current.get(item.key)} alt={item.name} /><div><span>{item.state === 'done' ? t("已上传") : item.state === 'uploading' ? t("上传中…") : item.state === 'failed' ? t("上传未确认") : t("等待上传")}</span>{item.error && <small>{item.error}</small>}<div>{item.state === 'failed' && <button type="button" disabled={loading || imageBusy} onClick={() => void imageAction(item, false)}>{t("重试上传")}</button>}<button type="button" disabled={loading || imageBusy} onClick={() => void imageAction(item, true)}>{t("移除图片")}</button></div></div></article>)}</div>}
            {replyImages.length > 0 && (imagesDetached || needsReload) && <div className="oo-reader-image-recovery"><p>{t("请核对最新讨论中是否已有这条回复。")}{canDiscardImages ? t("服务器已提供新图片草稿，可以清除上一组本地待发列表后重新选择。") : t("当前图片仍需由原草稿确认或移除，清空界面不会取消服务器上的待发图片。")}</p>{canDiscardImages && <button type="button" disabled={imageBusy} onClick={() => setDiscardImages(true)}>{t("清除本地待发图片")}</button>}</div>}
          </div>
          <div className="oo-reader-compose-actions">{actionContext?.actions.reply.supportsImages && <button type="button" disabled={interactionsDisabled || needsReload || replyImages.length >= 4} onClick={() => imageInput.current?.click()}><ImagePlus size={19} />{t("添加图片")}</button>}<span>{replyText.length}{actionContext?.actions.reply.maxLength ? ` / ${actionContext.actions.reply.maxLength}` : ''}</span><Button rounded inline type="submit" disabled={interactionsDisabled || needsReload || (!replyText.trim() && !replyImages.length) || replyImages.some(item => item.state !== 'done') || Boolean(replyTarget && !selectedTarget)}>{actionBusy === 'reply' ? <LoaderCircle size={17} className="oo-spin" /> : <Send size={17} />}{actionBusy === 'reply' ? t("发表中") : t("发表")}</Button></div>
        </form> : <div className="oo-reader-rating"><p>{rating?.average !== undefined ? `${rating.average.toFixed(1)} 分 · ${rating.count || 0} 人评分` : t("选择你的评分")}</p><div className="oo-reader-stars" role="radiogroup" aria-label={t("评分星级")}>{[1, 2, 3, 4, 5].map((score) => <button key={score} type="button" role="radio" aria-checked={selectedScore === score} aria-label={`${score} 星`} disabled={Boolean(actionBusy) || imageBusy} onClick={() => setSelectedScore(score)}><Star size={31} fill={score <= selectedScore ? 'currentColor' : 'none'} /></button>)}</div><div className="oo-reader-rating-actions"><button type="button" disabled={Boolean(actionBusy) || !rating?.score} onClick={() => setSelectedScore(0)}>{t("撤销评分")}</button><span>{selectedScore ? `${selectedScore} 星` : t("未评分")}</span><Button rounded inline disabled={interactionsDisabled || needsReload || selectedScore === rating?.score} onClick={() => void submitAction('rate', { score: selectedScore })}>{actionBusy === 'rate' ? <LoaderCircle size={17} className="oo-spin" /> : <Check size={17} />}{t("确认评分")}</Button></div></div>}
      </section>}
      <footer className="oo-reader-bottom" hidden={panel === 'reply'} aria-label={t("帖子互动")}><button type="button" className="oo-reader-reply-entry" disabled={interactionsDisabled} onClick={() => beginReply()}><PencilLine size={17} /><span>{hasDraft ? t("继续编辑") : t("说说你的看法")}</span></button>
        {post?.status === 'ready' && <button type="button" className="oo-reader-comments-jump" aria-label={t('跳到评论区')}
          onClick={() => repliesRef.current?.scrollIntoView({ block: 'start' })}>
          <MessageCircle size={21} />{count > 0 && <sup>{countLabel}</sup>}
        </button>}
        <button type="button" disabled={interactionsDisabled} onClick={() => void submitAction('like', { desiredState: !actionContext?.actions.like.active })} aria-label={t("点赞帖子")} aria-pressed={actionContext?.actions.like.active || false}>{actionBusy === 'like' ? <LoaderCircle size={21} className="oo-spin" /> : <ThumbsUp size={21} fill={actionContext?.actions.like.active ? 'currentColor' : 'none'} />}<span>{post?.likes || t("点赞")}</span></button><button type="button" disabled={interactionsDisabled} onClick={() => void submitAction('bookmark', { desiredState: !actionContext?.actions.bookmark.active })} aria-label={t("收藏帖子")} aria-pressed={actionContext?.actions.bookmark.active || false}>{actionBusy === 'bookmark' ? <LoaderCircle size={21} className="oo-spin" /> : <Bookmark size={21} fill={actionContext?.actions.bookmark.active ? 'currentColor' : 'none'} />}<span>{actionContext?.actions.bookmark.active ? t("已收藏") : t("收藏")}</span></button>{(rating?.enabled || rating?.average !== undefined || Boolean(rating?.score)) ? <button type="button" disabled={interactionsDisabled} onClick={() => { if (canAct('rate')) { setSelectedScore(rating?.score || 0); showPanel('rate'); } }} aria-label={t("评分帖子")}><Star size={21} fill={rating?.score ? 'currentColor' : 'none'} /><span>{rating?.score ? `${rating.score}星` : t("评分")}</span></button> : coinContext?.status !== 'unsupported' && coinContext ? <button type="button" disabled={interactionsDisabled} aria-label={t("帖子投币入口")} onClick={() => { if (coinContext.status === 'login_required') onLogin(); else contentRef.current?.querySelector('.oo-coin-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}><Coins size={21} /><span>{coinContext.myCoins ? `已投${coinContext.myCoins}币` : t("投币")}</span></button> : null}</footer>
    </div>
    {discardImages && <div className="oo-reader-leave-shade"><section role="dialog" aria-modal="true" aria-label={t("清除本地待发图片")}><h2>{t("清除本地图片列表？")}</h2><p>{t("回复文字会保留。此操作只清除本地待发列表，不删除服务器上的图片或已经发表的留言。")}</p><Button rounded tonal onClick={() => setDiscardImages(false)}>{t("保留图片")}</Button><Button rounded clear onClick={() => { imagePreviews.current.forEach(url => URL.revokeObjectURL(url)); imagePreviews.current.clear(); imageContext.current = null; setReplyImages([]); setDiscardImages(false); setImagesDetached(false); setRevision(value => value + 1); }}>{t("清除并重新核对")}</Button></section></div>}
    {active && reporting?.report && user && loadedFor.current === user.profileUrl &&
      <ReplyReport key={reporting.id} reply={reporting} page={reporting.report} onDismiss={() => setReporting(null)}
        onSent={() => {
          setReported(previous => new Set(previous).add(reporting.id));
          setReporting(null); setToast(t('举报已提交'));
        }} />}
    <ZipUnlockDialog context={zipDialog} active={active} onClose={() => setZipDialog(null)} onLogin={onLogin} onWallet={() => { setZipDialog(null); openForumPage('/account?view=wallet'); }} onReload={reloadReader} onBusyChange={setZipBusy} onComplete={updated => { setPost(previous => previous ? { ...previous, zipUnlocks: previous.zipUnlocks?.map(item => item.href === updated.href ? updated : item) } : previous); }} />
    {leave && <div className="oo-reader-leave-shade"><section role="dialog" aria-modal="true" aria-label={t("离开回复编辑")}><h2>{t("离开当前帖子？")}</h2><p>{t("尚未发表的回复会丢失。已经上传的图片仍以服务器草稿状态为准。")}</p><Button rounded tonal onClick={() => { leaveDestination.current = null; setLeave(false); beginReply(); }}>{t("继续编辑")}</Button><Button rounded clear onClick={() => { const destination = leaveDestination.current; allowNavigation.current = true; if (destination) { if (destination.mode === 'page') openAppPage(destination.path); else openForumPage(destination.path); } else onBack(); }}>{t("放弃回复并离开")}</Button></section></div>}
    {reactionError ? <div className="oo-reader-toast" role="alert"><CircleAlert size={16} />{reactionError}</div>
      : toast && <div className="oo-reader-toast" role="status"><Check size={16} />{toast}</div>}
  </section>;
}


