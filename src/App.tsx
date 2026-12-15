import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { App as KonstaApp, Button, Navbar, Page } from 'konsta/react';
import { ArrowLeft, Bell, ChevronRight, Home, Layers3, Search, UserRound, WifiOff, AlertCircle, X } from 'lucide-react';
import { forumRoutes, loadHome, loadPosts, postsPath, type HomeData, type Post, type PostPage, type FeedControls, type ForumSearch } from './lib/forum';
import { FORUM_ORIGIN, openForumPage, openAppPage, shareForumPage, syncNativeTheme, showContentLink, downloadForumFile } from './lib/native';
import { resolveAppDestination } from './lib/app-navigation';
import AuthPanel from './components/AuthPanel';
import ScreenRecovery from './components/ScreenRecovery';
import MessageCenter from './components/MessageCenter';
import { NoticeReadProvider } from './components/NoticeRead';
import CommunityHeader from './components/CommunityHeader';
import PostReader from './components/PostReader';
import SectionIcon from './components/SectionIcon';
import { DiscoverUpdates, FeedTools } from './components/DiscoverUpdates';
import CommunityHighlights from './components/CommunityHighlights';
import CommunityShortcuts from './components/CommunityShortcuts';
import ForumNavigation from './components/ForumNavigation';
import { usePullRefresh } from './components/PullRefresh';
import FeedTail from './components/FeedTail';
import FeedPostCard from './components/FeedPostCard';
import ProfileCenter, { memberPath, type LoginTarget } from './components/ProfileCenter';
import SearchFilters, { AppliedFilters } from './components/SearchFilters';
import type { MessageKind } from './lib/messages';
import RegistrationPanel from './components/RegistrationPanel';
import MessageThread from './components/MessageThread';
import ForumPage from './components/ForumPage';
import PostEditor from './components/PostEditor';
import AppPanels, { ContentLinkSheet } from './components/AppPanels';
import { dismissSurface } from './components/dismissSurface';
import AboutApp, { UpdateNotice } from './components/AboutApp';
import { useAutoUpdate } from './lib/use-auto-update';
import AiNewsPage from './components/AiNewsPage';
import { isAiNewsPath } from './lib/ai-news';
import TreasurePage, { type TreasureFilters } from './components/TreasurePage';
import LanguagePage from './components/LanguagePage';
import { useUiText } from './lib/ui-language';
import WalletPage from './components/WalletPage';
import { useQuietRefresh } from './lib/use-quiet-refresh';
import { useForumActivity } from './lib/use-activity';
import { VisitedTopicsProvider } from './lib/visited';

type Tab = 'home' | 'categories' | 'messages' | 'profile';
type Appearance = 'system' | 'light' | 'dark';
type FeedMode = 'all' | 'replies' | 'day' | 'hot' | 'heat' | 'featured';
type Screen = 'auth' | 'post' | 'registration' | 'registration-rules' | 'thread' | 'page' | 'editor' | 'local';

const tabs: Array<{ id: Tab; label: string; Icon: typeof Home }> = [
  { id: 'home', label: '首页', Icon: Home },
  { id: 'categories', label: '板块', Icon: Layers3 },
  { id: 'messages', label: '消息', Icon: Bell },
  { id: 'profile', label: '我的', Icon: UserRound },
];



function currentNavigation(): { tab: Tab; section?: number } {
  if (tabs.some(item => item.id === history.state?.ooTab)) {
    return { tab: history.state.ooTab, section: history.state.ooSection };
  }
  const [tab, sectionId] = window.location.hash.slice(1).split('/');
  const knownTab = tabs.some((item) => item.id === tab) ? (tab as Tab) : 'home';
  const section = sectionId && /^\d+$/.test(sectionId) ? Number(sectionId) : undefined;
  return { tab: knownTab, section };
}

function appHistoryDepth(): number {
  const depth: unknown = history.state?.ooDepth;
  return typeof depth === 'number' && Number.isSafeInteger(depth) && depth >= 0 ? depth : 0;
}

function initialAppearance(): Appearance {
  try {
    const value = localStorage.getItem('oo_android_theme');
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

function sameFilters(a: ForumSearch, b: ForumSearch) {
  return (['author', 'level', 'attach', 'scope'] as const).every(key => (a[key] || '') === (b[key] || ''));
}

function activeFilters(filters: ForumSearch): ForumSearch {
  // The default radio alone must not turn a reset into an empty /search.
  return filters.scope === 'topics' && !filters.author && !filters.level && !filters.attach ? {} : filters;
}

interface LoadedFeed extends FeedControls {
  posts: Post[];
  paths: Set<string>;
  nextUrl?: string;
}

function mergePage(path: string, result: PostPage, previous?: LoadedFeed): LoadedFeed {
  // Keep distinct comment anchors, but render a given destination only once.
  const posts = previous ? [...previous.posts] : [];
  const seen = new Set(posts.map(post => post.href));
  for (const post of result.posts) {
    if (seen.has(post.href)) continue;
    seen.add(post.href);
    posts.push(post);
  }
  // Compare actual request paths, not fragments; a looping next link must not refetch a page.
  const paths = new Set(previous?.paths).add(path);
  const nextUrl = result.hasNext && result.nextUrl ? postsPath({ nextUrl: result.nextUrl }) : undefined;
  const { jump, orderLinks, boardInfo } = previous || result;
  return { posts, paths, jump, orderLinks, boardInfo, nextUrl: nextUrl && !paths.has(nextUrl) ? nextUrl : undefined };
}

function refreshFeedHead(previous: LoadedFeed, path: string, result: PostPage): LoadedFeed {
  const head = mergePage(path, result);
  if (previous.paths.size === 1 || !head.nextUrl) return head;
  // Reconcile a moving first page with the already loaded tail, without
  // dropping the last item that slid onto page 2 when a new topic arrived.
  const seen = new Set(head.posts.map(item => item.href));
  if (!previous.posts.some(item => seen.has(item.href))) return head;
  return { ...previous, jump: head.jump, boardInfo: head.boardInfo, posts: [...head.posts, ...previous.posts.filter(item => !seen.has(item.href))] };
}

function messageFrom(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return '连接社区时遇到问题，请稍后重试。';
}

function LoadingPosts() {
  const { t } = useUiText();
  return <div className="oo-post-list" role="status" aria-label={t("正在加载帖子")}>{Array.from({ length: 4 }, (_, index) => <div className="oo-skeleton-card" key={index}><span className="oo-skeleton oo-skeleton-meta" /><span className="oo-skeleton oo-skeleton-title" /><span className="oo-skeleton oo-skeleton-line" /><span className="oo-skeleton oo-skeleton-short" /></div>)}</div>;
}

function EmptyState({ icon: Icon = Search, title, detail, action, onAction }: { icon?: typeof Home; title: string; detail: string; action?: string; onAction?: () => void }) {
  const { t } = useUiText();
  return <div className="oo-empty"><span className="oo-empty-icon"><Icon size={30} strokeWidth={1.6} /></span><h2>{t(title)}</h2><p>{t(detail)}</p>{action && <Button rounded inline tonal onClick={onAction}>{t(action)}</Button>}</div>;
}

export default function App() {
  const { t } = useUiText();
  const navigation = useMemo(currentNavigation, []);
  const [tab, setTab] = useState<Tab>(navigation.tab);
  const [selectedSection, setSelectedSection] = useState<number | undefined>(navigation.section);
  const [home, setHome] = useState<HomeData | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState('');
  const [homeRequest, setHomeRequest] = useState({ afterAuth: false });
  const [postPage, setPostPage] = useState<LoadedFeed | null>(null);
  const [postsLoading, setPostsLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [postsError, setPostsError] = useState('');
  const [postsRevision, setPostsRevision] = useState(0);
  const [moreError, setMoreError] = useState('');
  const [searchInput, setSearchInput] = useState<string>(typeof history.state?.ooSearchInput === 'string' ? history.state.ooSearchInput : '');
  const [query, setQuery] = useState<string>(typeof history.state?.ooQuery === 'string' ? history.state.ooQuery : '');
  const [feedMode, setFeedMode] = useState<FeedMode>(['all','replies','day','hot','heat','featured'].includes(history.state?.ooFeed) ? history.state.ooFeed : 'all');
  const [searchFilters, setSearchFilters] = useState<ForumSearch>(history.state?.ooFilters || {});
  const [firstPagePath, setFirstPagePath] = useState<string | undefined>(history.state?.ooFirstPage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [messageKind, setMessageKind] = useState<MessageKind>(['notifications', 'letters', 'staff'].includes(history.state?.ooMessageKind) ? history.state.ooMessageKind : 'notifications');
  const [boardLookup, setBoardLookup] = useState<string | null>(null);
  const [navHidden, setNavHidden] = useState(false);
  const lastScroll = useRef(0);
  const tabScroll = useRef(new Map<string, number>());
  const boardScroll = useRef(0);
  const [authOpen, setAuthOpen] = useState(window.location.hash === '#login');
  const [afterLogin, setAfterLogin] = useState<LoginTarget>();
  const authFinishing = useRef(false);
  const authDestination = useRef<LoginTarget | undefined>(undefined);
  const [queuedAuthPath, setQueuedAuthPath] = useState<LoginTarget>();
  const nativeReady = useRef(false);
  const [readerPath, setReaderPath] = useState<string | null>(() => typeof history.state?.ooReader === 'string' ? history.state.ooReader : null);
  const [registrationPath, setRegistrationPath] = useState<string | null>(() => typeof history.state?.ooRegister === 'string' ? history.state.ooRegister : window.location.hash === '#register' ? '/register' : null);
  const [registrationRulePath, setRegistrationRulePath] = useState<string | null>(() => typeof history.state?.ooRegistrationRule === 'string' ? history.state.ooRegistrationRule : null);
  const [threadPath, setThreadPath] = useState<string | null>(() => typeof history.state?.ooThread === 'string' ? history.state.ooThread : null);
  const [pagePath, setPagePath] = useState<string | null>(() => history.state?.ooPage || null);
  const [editorPath, setEditorPath] = useState<string | null>(() => history.state?.ooEditor || null);
  const [localScreen, setLocalScreen] = useState<'settings' | 'tools' | 'about' | 'wallet' | null>(() => history.state?.ooLocal || null);
  // Only the immediate forum parent stays mounted. Never put content or form data in history.
  const [coveredPage, setCoveredPage] = useState<{ path: string; layer: number } | null>(null);
  const pageLayer: number = history.state?.ooPageLayer ?? 0;
  const [restored, setRestored] = useState(false);
  const returnInbox = useRef<MessageKind | null>(null);
  const [closingScreen, setClosingScreen] = useState<Screen | null>(null);
  const [notification, setNotification] = useState('');
  const [contentLink, setContentLink] = useState<string | null>(null);
  const linkSheet = useRef<HTMLDivElement>(null);
  const filtersScreen = useRef<HTMLElement>(null);
  const dismissLink = useCallback(() => dismissSurface(linkSheet, () => setContentLink(null)), []);
  const dismissFilters = useCallback(() => dismissSurface(filtersScreen, () => setFiltersOpen(false)), []);
  const exitTimer = useRef<number | undefined>(undefined);
  const backPending = useRef(false);
  const [appearance, setAppearance] = useState<Appearance>(initialAppearance);
  const [treasureFilters, setTreasureFilters] = useState<TreasureFilters>({ query: '', extension: '' });
  const [online, setOnline] = useState(navigator.onLine !== false);
  const connected = useRef(online);
  const deferredFeed = useRef(false);
  const homeController = useRef<AbortController | null>(null);
  const [foreground, setForeground] = useState(() => !document.hidden && (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive !== false);
  const [messageRefresh, setMessageRefresh] = useState(0);
  const [messagePending, setMessagePending] = useState(false);
  const contentRef = useRef<HTMLElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  // Home has two rows, search has one, and the offline banner can wrap.
  // Keep scrollTop=0 at the first item rather than underneath the floating bar.
  useLayoutEffect(() => {
    const bar = topbarRef.current;
    const main = contentRef.current;
    if (!bar || !main) return;
    function measure() {
      main?.style.setProperty('--oo-top-inset', (bar?.offsetHeight || 0) + 'px');
    }
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [tab]);
  const readingPosition = useRef<{ card: HTMLElement; offset: number; top: number } | null>(null);
  const refreshController = useRef<AbortController | null>(null);
  const loadMoreController = useRef<AbortController | null>(null);
  const searchRef = useRef<HTMLFormElement>(null);

  const sections = home?.sections ?? [];
  const boardTerm = boardLookup?.normalize('NFKC').trim().toLowerCase();
  const visibleSections = boardTerm ? sections.filter(item =>
    [item.name, item.description].some(text => text?.normalize('NFKC').toLowerCase().includes(boardTerm))) : sections;
  const section = sections.find((item) => item.id === selectedSection);
  const sectionNames = useMemo(() => new Map(home?.sections.map(item => [item.id, item.name])), [home?.sections]);
  const user = home?.user;
  useForumActivity(user?.profileUrl);
  useEffect(() => { setTreasureFilters({ query: '', extension: '' }); }, [user?.profileUrl]);
  const showingCategoryPosts = tab === 'categories' && selectedSection !== undefined;
  const showingFeed = tab === 'home' || showingCategoryPosts;
  const displayedPosts = postPage?.posts ?? [];
  const feedRequest = useMemo(() => ({
    section: selectedSection, query: query || undefined, page: 1, nextUrl: firstPagePath,
    order: feedMode === 'all' ? undefined : feedMode, filters: searchFilters,
  }), [selectedSection, query, firstPagePath, feedMode, searchFilters]);
  const isSearching = Boolean(query || firstPagePath?.startsWith('/search?') || Object.values(searchFilters).some(Boolean)
    || (tab === 'home' && selectedSection !== undefined && !firstPagePath));
  const overlayOpen = authOpen || Boolean(readerPath || registrationPath || threadPath || pagePath || editorPath || localScreen || contentLink) || filtersOpen;
  const [notificationCheck, setNotificationCheck] = useState(0);
  useEffect(() => {
    if (localScreen !== 'about') setNotificationCheck(0);
  }, [localScreen]);
  const automatic = useAutoUpdate(foreground && online && localScreen !== 'about');
  const canPage = showingFeed && foreground && online && !overlayOpen && !postsLoading;
  const screenState = () => ({ ooPageLayer: pageLayer, ooParentIsPanel: history.state?.ooParentIsPanel === true, ooReader: readerPath, ooRegister: registrationPath, ooRegistrationRule: registrationRulePath, ooThread: threadPath, ooPage: pagePath, ooEditor: editorPath, ooLocal: localScreen, ooTab: tab, ooSection: selectedSection, ooFromBoardList: showingCategoryPosts && history.state?.ooFromBoardList === true, ooQuery: query, ooSearchInput: searchInput, ooFilters: searchFilters, ooFeed: feedMode, ooFirstPage: firstPagePath, ooMessageKind: messageKind, ooDepth: appHistoryDepth(), ooAuthOverlay: authOpen && history.state?.ooAuthOverlay === true, ooRegistrationFromAuth: Boolean(registrationPath) && history.state?.ooRegistrationFromAuth === true, ooRegistrationOverlay: Boolean(registrationPath) && history.state?.ooRegistrationOverlay === true });
  const clearedScreens = { ooReader: null, ooRegister: null, ooRegistrationRule: null, ooThread: null, ooPage: null, ooEditor: null, ooLocal: null };
  const currentScreenHash = () => registrationRulePath ? '#registration-rules' : localScreen ? `#${localScreen}` : editorPath ? '#editor' : pagePath ? '#page' : threadPath ? '#conversation' : readerPath ? `#post/${new URL(readerPath, 'https://openorigin.link').searchParams.get('id')}` : `#${tab}${selectedSection === undefined ? '' : `/${selectedSection}`}`;
  function clearPanels(keepPage = false) {
    const retain = keepPage && pagePath && !isAiNewsPath(pagePath)
      && ![forumRoutes.treasure, '/__openorigin_app__/language'].includes(new URL(pagePath, FORUM_ORIGIN).pathname);
    setCoveredPage(retain && pagePath ? { path: pagePath, layer: pageLayer } : null);
    returnInbox.current = null;
    setReaderPath(null); setRegistrationPath(null); setRegistrationRulePath(null); setThreadPath(null); setPagePath(null); setEditorPath(null); setLocalScreen(null);
    setAuthOpen(false); setClosingScreen(null); setContentLink(null); setNavHidden(false);
    window.clearTimeout(exitTimer.current);
    exitTimer.current = undefined;
    backPending.current = false;
  }
  function pushScreen(state: Record<string, unknown>, hash: string) {
    const depth = appHistoryDepth();
    history.replaceState(screenState(), '', window.location.href);
    history.pushState({ ...state, ooParentIsPanel: overlayOpen, ooDepth: depth + 1 }, '', hash);
    setRestored(false);
  }

  const resetAccountFeed = useCallback(() => {
    setCoveredPage(null);
    readingPosition.current = null;
    setPostPage(null);
    setPostsRevision(value => value + 1);
  }, []);

  function refreshAfterAuth() {
    setHomeRequest({ afterAuth: true });
    resetAccountFeed();
  }

  function refresh() {
    if (tab === 'messages') {
      setMessagePending(true);
      setMessageRefresh(value => value + 1);
      return;
    }
    setHomeRequest({ afterAuth: false });
    if (showingFeed) setPostsRevision(value => value + 1);
  }

  const finishMessageRefresh = useCallback((revision: number) => {
    if (revision === messageRefresh) setMessagePending(false);
  }, [messageRefresh]);
  useEffect(() => { if (tab !== 'messages' || !user) setMessagePending(false); }, [tab, user?.profileUrl]);
  const pull = usePullRefresh({
    enabled: online && !overlayOpen && (showingFeed || tab === 'categories' || (tab === 'messages' && Boolean(user))),
    refreshing: tab === 'messages' ? messagePending : showingFeed ? postsLoading && Boolean(postPage)
      : tab === 'categories' && homeLoading && Boolean(home),
    onRefresh: refresh,
  });

  // Sharing and the file picker both resume the activity. Revalidate the
  // account, not a healthy paged list, unless the identity actually changed.
  const resumeCommunity = useEffectEvent(() => {
    if (!connected.current) return;
    const retryFeed = deferredFeed.current && !postPage?.posts.length || !postPage && Boolean(postsError);
    setHomeRequest({ afterAuth: false });
    if (retryFeed) setPostsRevision(value => value + 1);
  });

  useEffect(() => {
    if (!connected.current) {
      setHomeLoading(false);
      return;
    }
    const controller = new AbortController();
    homeController.current = controller;
    setHomeLoading(true);
    setHomeError('');
    loadHome(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (!homeRequest.afterAuth && home && home.user?.profileUrl !== result.user?.profileUrl) {
        resetAccountFeed();
      }
      setHome(result);
    }).catch((error) => {
      if (!controller.signal.aborted) setHomeError(messageFrom(error));
    }).finally(() => {
      if (homeController.current === controller) homeController.current = null;
      if (!controller.signal.aborted) setHomeLoading(false);
    });
    return () => {
      controller.abort();
      if (homeController.current === controller) homeController.current = null;
    };
  }, [homeRequest]);

  // Drop another channel's data before paint, but keep this feed mounted during refresh.
  useLayoutEffect(() => {
    readingPosition.current = null;
    setPostPage(null);
  }, [feedRequest]);

  useLayoutEffect(() => {
    if (!connected.current) {
      deferredFeed.current = true;
      setPostsLoading(false);
      setPostsError('');
      setMoreError('');
      setLoadingMore(false);
      return;
    }
    deferredFeed.current = false;
    const controller = new AbortController();
    refreshController.current = controller;
    setLoadingMore(false);
    setMoreError('');
    setPostsLoading(true);
    setPostsError('');
    loadPosts(feedRequest, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setPostPage(mergePage(postsPath(feedRequest), result));
    }).catch(error => {
      if (!controller.signal.aborted) setPostsError(messageFrom(error));
    }).finally(() => {
      if (refreshController.current === controller) refreshController.current = null;
      if (!controller.signal.aborted) setPostsLoading(false);
    });
    return () => {
      controller.abort();
      if (refreshController.current === controller) refreshController.current = null;
      loadMoreController.current?.abort();
      loadMoreController.current = null;
    };
  }, [feedRequest, postsRevision]);

  // Never insert rows above the reader's viewport or replace a search result.
  const liveFeed = canPage && postPage && !isSearching && !loadingMore && !moreError && !postsError;
  useQuietRefresh(liveFeed ? JSON.stringify([feedRequest, user?.profileUrl, postsRevision]) : null, 30_000, async signal => {
    const root = contentRef.current;
    const atTop = () => root && root.scrollTop <= 2 && !readingPosition.current &&
      !loadMoreController.current && !refreshController.current && !searchRef.current?.contains(document.activeElement);
    if (!postPage || !atTop()) return;
    const result = await loadPosts(feedRequest, signal);
    if (signal.aborted || !atTop() || (!result.posts.length && postPage.posts.length)) return;
    const updated = refreshFeedHead(postPage, postsPath(feedRequest), result);
    setPostPage(current => current === postPage ? updated : current);
  });

  const openFeedPost = useCallback((path: string, card?: HTMLElement | null) => {
    const root = contentRef.current;
    if (root && card) {
      // A refresh started before the tap must not replace the paged list behind the reader.
      if (refreshController.current) {
        refreshController.current.abort();
        refreshController.current = null;
        setPostsLoading(false);
      }
      readingPosition.current = {
        card, top: root.scrollTop,
        offset: card.getBoundingClientRect().top - root.getBoundingClientRect().top,
      };
    }
    openForumPage(path);
  }, []);

  useLayoutEffect(() => {
    const saved = readingPosition.current;
    const root = contentRef.current;
    if (!saved || !root || overlayOpen) return;
    readingPosition.current = null;
    if (!showingFeed) return;
    // Follow the tapped card even if the height of an earlier image changed.
    const top = root.contains(saved.card)
      ? root.scrollTop + saved.card.getBoundingClientRect().top - root.getBoundingClientRect().top - saved.offset
      : saved.top;
    root.scrollTo({ top, behavior: 'instant' });
    lastScroll.current = root.scrollTop;
  }, [overlayOpen, showingFeed]);

  function requestLogin(path?: LoginTarget, force = false) {
    if (user && !force) { if (path) openForumPage(typeof path === 'string' ? path : memberPath(path, user)); return; }
    if (force && user) {
      setHome(previous => previous ? { ...previous, user: null } : previous);
      resetAccountFeed();
    }
    setAfterLogin(path);
    if (!authOpen) pushScreen({ ...screenState(), ooAuthOverlay: true }, '#login');
    setAuthOpen(true);
  }

  function finishLogin() {
    if (authFinishing.current) return;
    window.clearTimeout(exitTimer.current);
    exitTimer.current = undefined;
    backPending.current = false;
    setClosingScreen(null);
    setAuthOpen(false);
    setAfterLogin(undefined);
    if (history.state?.ooAuthOverlay) {
      authFinishing.current = true;
      authDestination.current = afterLogin;
      history.back();
    } else {
      history.replaceState({ ...screenState(), ooAuthOverlay: false }, '', currentScreenHash());
      setQueuedAuthPath(afterLogin);
    }
    refreshAfterAuth();
  }

  function finishBack() {
    if (exitTimer.current === undefined) return;
    window.clearTimeout(exitTimer.current);
    exitTimer.current = undefined;
    if (appHistoryDepth() > 0) history.back();
    else navigate(tab, selectedSection, { replace: true });
  }

  function closeScreen(screen: Screen, inbox?: MessageKind) {
    if (backPending.current) return;
    backPending.current = true;
    returnInbox.current = inbox ?? null;
    if (screen === 'auth') setAfterLogin(undefined);
    setClosingScreen(screen);
    // The animation drives completion. Bound the wait if the WebView cancels it.
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    exitTimer.current = window.setTimeout(finishBack, reduced ? 0 : 290);
  }

  useEffect(() => {
    if (!closingScreen) return;
    const ended = (event: AnimationEvent) => {
      if (event.animationName !== 'oo-screen-exit' && event.animationName !== 'oo-screen-settle') return;
      if (event.target instanceof HTMLElement && event.target.matches('.oo-screen-enter.is-closing')) finishBack();
    };
    window.addEventListener('animationend', ended);
    return () => window.removeEventListener('animationend', ended);
  }, [closingScreen]);

  useEffect(() => () => window.clearTimeout(exitTimer.current), []);

  useEffect(() => {
    if (home?.user && authOpen) {
      finishLogin();
    }
  }, [home?.user, authOpen, afterLogin, tab, selectedSection, readerPath, threadPath, registrationPath]);

  useEffect(() => {
    const onPopState = () => {
      const depth = appHistoryDepth();
      setRestored(true);
      setCoveredPage(parent => parent && depth > parent.layer ? parent : null);
      window.clearTimeout(exitTimer.current);
      exitTimer.current = undefined;
      backPending.current = false;
      setClosingScreen(null);
      setFiltersOpen(false);
      setAuthOpen(window.location.hash === '#login');
      if (window.location.hash !== '#login' && window.location.hash !== '#register' && typeof history.state?.ooRegister !== 'string') setAfterLogin(undefined);
      setReaderPath(typeof history.state?.ooReader === 'string' ? history.state.ooReader : null);
      setRegistrationPath(typeof history.state?.ooRegister === 'string' ? history.state.ooRegister : window.location.hash === '#register' ? '/register' : null);
      setRegistrationRulePath(typeof history.state?.ooRegistrationRule === 'string' ? history.state.ooRegistrationRule : null);
      setThreadPath(typeof history.state?.ooThread === 'string' ? history.state.ooThread : null);
      setPagePath(typeof history.state?.ooPage === 'string' ? history.state.ooPage : null);
      setEditorPath(typeof history.state?.ooEditor === 'string' ? history.state.ooEditor : null);
      setLocalScreen(['settings', 'tools', 'about', 'wallet'].includes(history.state?.ooLocal) ? history.state.ooLocal : null);
      setFirstPagePath(typeof history.state?.ooFirstPage === 'string' ? history.state.ooFirstPage : undefined);
      setContentLink(null);
      const next = currentNavigation();
      setTab(next.tab);
      setNavHidden(false);
      setSelectedSection(next.section);
      setQuery(typeof history.state?.ooQuery === 'string' ? history.state.ooQuery : '');
      setSearchInput(typeof history.state?.ooSearchInput === 'string' ? history.state.ooSearchInput : '');
      const restoredFilters: ForumSearch = history.state?.ooFilters || {};
      setSearchFilters(previous => sameFilters(previous, restoredFilters) ? previous : restoredFilters);
      setFeedMode(['all','replies','day','hot','heat','featured'].includes(history.state?.ooFeed) ? history.state.ooFeed : 'all');
      const inbox = returnInbox.current;
      returnInbox.current = null;
      if (inbox && next.tab === 'messages' && window.location.hash === '#messages') {
        history.replaceState({ ...history.state, ooMessageKind: inbox }, '', window.location.href);
      }
      setMessageKind(['notifications', 'letters', 'staff'].includes(history.state?.ooMessageKind) ? history.state.ooMessageKind : 'notifications');
      if (authFinishing.current) {
        authFinishing.current = false;
        setQueuedAuthPath(authDestination.current);
        authDestination.current = undefined;
      }
    };
    let paused = (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive === false;
    const onVisibility = () => setForeground(!paused && !document.hidden);
    const onPause = () => { paused = true; onVisibility(); };
    const onResume = () => { paused = false; onVisibility(); resumeCommunity(); };
    const onOnline = () => {
      connected.current = true;
      setOnline(true);
      resumeCommunity();
    };
    const onOffline = () => {
      connected.current = false;
      setOnline(false);
      // Cancel reads, never queue an interaction. Keep already rendered rows
      // and do not reset a healthy multi-page feed after a brief outage.
      homeController.current?.abort();
      setHomeLoading(false);
      if (refreshController.current) {
        refreshController.current.abort();
        refreshController.current = null;
        deferredFeed.current = true;
        setPostsLoading(false);
      }
      if (loadMoreController.current) {
        loadMoreController.current.abort();
        loadMoreController.current = null;
        setLoadingMore(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('openorigin:pause', onPause);
    window.addEventListener('openorigin:resume', onResume);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('openorigin:pause', onPause);
      window.removeEventListener('openorigin:resume', onResume);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      event.preventDefault();
      const { path, mode } = (event as CustomEvent<{ path: string; mode?: string }>).detail;
      if (path === 'https://openorigin.link/__openorigin_app__/about#release-notice') {
        // Never clear an editor, dialog, reader reply or unsent private message on a warm start.
        if (localScreen !== 'about' && (overlayOpen || closingScreen || backPending.current)) {
          setNotification(t('发现新版本。请先完成当前操作，再到「我的 → 版本与更新」查看。'));
          return;
        }
        setNotificationCheck(value => value + 1);
        automatic.dismiss();
        if (localScreen === 'about') return;
      }
      if (backPending.current) return;
      const destination = resolveAppDestination(path, mode);
      if (destination.kind === 'login') { requestLogin(); return; }
      if (destination.kind === 'register') { openRegistration(destination.path); return; }
      if (destination.kind === 'thread') { openThread(destination.path); return; }
      if (destination.kind === 'inbox') { navigate('messages', undefined, { inbox: destination.inbox }); return; }
      if (destination.kind === 'home') { navigate('home'); return; }
      const next = { ...screenState(), ...clearedScreens };
      if (destination.kind === 'feed') {
        const url = new URL(destination.path, 'https://openorigin.link');
        const sectionId = url.searchParams.get('section');
        const board = sectionId && /^\d+$/.test(sectionId) ? Number(sectionId) : undefined;
        const keyword = url.searchParams.get('sosuo') || '';
        const filters: ForumSearch = {};
        if (url.pathname === '/search') {
          const author = url.searchParams.get('author');
          const level = url.searchParams.get('level');
          const attach = url.searchParams.get('attach');
          const scope = url.searchParams.get('scope');
          if (author) filters.author = author;
          if (level) filters.level = level;
          if (attach === '1' || attach === '0') filters.attach = attach;
          if (scope === 'topics' || scope === 'all') filters.scope = scope;
        }
        const requestedOrder = url.searchParams.get('order');
        const order: FeedMode = requestedOrder && ['replies', 'day', 'hot', 'heat', 'featured'].includes(requestedOrder) ? requestedOrder as FeedMode : 'all';
        pushScreen({ ...next, ooTab: 'home', ooSection: board, ooQuery: keyword, ooSearchInput: keyword, ooFilters: filters, ooFeed: order, ooFirstPage: destination.path }, '#home');
        clearPanels(); setTab('home'); setSelectedSection(board); setQuery(keyword); setSearchInput(keyword); setSearchFilters(filters); setFeedMode(order); setFirstPagePath(destination.path);
        contentRef.current?.scrollTo({ top: 0 });
        return;
      }
      if (destination.kind === 'reader') {
        pushScreen({ ...next, ooReader: destination.path }, `#post/${new URL(destination.path, 'https://openorigin.link').searchParams.get('id')}`);
        clearPanels(true); setReaderPath(destination.path);
      } else if (destination.kind === 'editor') {
        pushScreen({ ...next, ooEditor: destination.path }, '#editor');
        clearPanels(true); setEditorPath(destination.path);
      } else if (destination.kind === 'page') {
        if (destination.path === pagePath) return;
        pushScreen({ ...next, ooPage: destination.path, ooPageLayer: appHistoryDepth() + 1 }, '#page');
        clearPanels(true); setPagePath(destination.path);
      } else if (destination.kind === 'local') {
        pushScreen({ ...next, ooLocal: destination.screen }, `#${destination.screen}`);
        clearPanels(true); setLocalScreen(destination.screen);
      }
    };
    const onBack = (event: Event) => {
      if (!overlayOpen && selectedSection === undefined && !isSearching && !firstPagePath && tab === 'home' && appHistoryDepth() === 0) return;
      // Android needs a synchronous acknowledgement; the active screen may then protect a draft.
      event.preventDefault();
      queueMicrotask(() => {
        if ((event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen) return;
        if (contentLink) dismissLink();
        else if (filtersOpen) dismissFilters();
        else if (registrationRulePath && authOpen) closeScreen('auth');
        else if (registrationRulePath) closeScreen('registration-rules');
        else if (registrationPath) closeScreen('registration');
        else if (authOpen) closeScreen('auth');
        else if (editorPath) closeScreen('editor');
        else if (pagePath) closeScreen('page');
        else if (localScreen) closeScreen('local');
        else if (threadPath) closeScreen('thread');
        else if (readerPath) closeScreen('post');
        else if (tab === 'categories' && !showingCategoryPosts && boardLookup !== null) setBoardLookup(null);
        else if (appHistoryDepth() > 0) {
          if (!backPending.current) { backPending.current = true; history.back(); }
        } else { navigate('home', undefined, { replace: true }); }
      });
    };
    window.addEventListener('openorigin:navigate', onNavigate);
    window.addEventListener('openorigin:back', onBack);
    if (!nativeReady.current && window.OpenOriginAndroid?.ready) { nativeReady.current = true; window.OpenOriginAndroid.ready(); }
    return () => {
      window.removeEventListener('openorigin:navigate', onNavigate);
      window.removeEventListener('openorigin:back', onBack);
    };
  }, [tab, selectedSection, boardLookup, query, authOpen, user, readerPath, closingScreen, filtersOpen, registrationPath, registrationRulePath, threadPath, pagePath, editorPath, localScreen, firstPagePath, searchFilters, searchInput, feedMode, messageKind, contentLink, overlayOpen]);

  useEffect(() => {
    if (!queuedAuthPath || authOpen || registrationPath) return;
    // Profile URLs are account-specific. Resolve only after the new session's home response.
    if (typeof queuedAuthPath !== 'string' && tab === 'profile' && !user && homeLoading) return;
    setQueuedAuthPath(undefined);
    if (typeof queuedAuthPath === 'string') openForumPage(queuedAuthPath);
    else if (tab === 'profile' && !overlayOpen) {
      if (user) openForumPage(memberPath(queuedAuthPath, user));
      else setNotification(t('暂未读取到账号信息，请刷新后重试。'));
    }
  }, [queuedAuthPath, authOpen, registrationPath, homeLoading, user, tab, overlayOpen, t]);

  useEffect(() => {
    const onNotice = (event: Event) => setNotification((event as CustomEvent<{ message: string }>).detail.message);
    const onLink = (event: Event) => setContentLink((event as CustomEvent<{ url: string }>).detail.url);
    window.addEventListener('openorigin:notification', onNotice);
    window.addEventListener('openorigin:content-link', onLink);
    return () => { window.removeEventListener('openorigin:notification', onNotice); window.removeEventListener('openorigin:content-link', onLink); };
  }, []);

  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => setNotification(''), 3200);
    return () => window.clearTimeout(timer);
  }, [notification]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = appearance === 'dark' || (appearance === 'system' && media.matches);
      document.documentElement.classList.remove('k-md-monochrome');
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      meta?.setAttribute('content', dark ? '#101010' : '#ffffff');
      syncNativeTheme(appearance);
      window.dispatchEvent(new CustomEvent('openorigin:theme', { detail: { appearance, dark } }));
    };
    try { localStorage.setItem('oo_android_theme', appearance); } catch { /* Private storage can be disabled by the WebView. */ }
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [appearance]);

  function navigate(next: Tab, nextSection?: number, options: { replace?: boolean; inbox?: MessageKind } = {}) {
    tabScroll.current.set(`${tab}/${selectedSection || 0}`, contentRef.current?.scrollTop || 0);
    if (tab !== next || selectedSection !== nextSection || overlayOpen || firstPagePath || isSearching || options.inbox && options.inbox !== messageKind) {
      const state = { ...screenState(), ...clearedScreens, ooTab: next, ooSection: nextSection, ooFromBoardList: tab === 'categories' && !showingCategoryPosts && nextSection !== undefined, ooQuery: '', ooSearchInput: '', ooFilters: {}, ooFeed: 'all', ooFirstPage: undefined, ooMessageKind: options.inbox ?? messageKind };
      const hash = `#${next}${nextSection === undefined ? '' : `/${nextSection}`}`;
      if (options.replace) history.replaceState(state, '', hash);
      else pushScreen(state, hash);
    }
    clearPanels();
    setTab(next);
    setSelectedSection(nextSection);
    setQuery('');
    setSearchInput('');
    if (options.inbox) setMessageKind(options.inbox);
    setFeedMode('all');
    setFirstPagePath(undefined);
    setSearchFilters(previous => Object.values(previous).some(Boolean) ? {} : previous);
    requestAnimationFrame(() => contentRef.current?.scrollTo({ top: tabScroll.current.get(`${next}/${nextSection || 0}`) || 0, behavior: 'instant' }));
    setAuthOpen(false);
  }

  function openRegistration(path = '/register') {
    pushScreen({ ...screenState(), ...(authOpen ? {} : clearedScreens), ooRegister: path, ooRegistrationRule: null, ooAuthOverlay: false, ooRegistrationFromAuth: authOpen, ooRegistrationOverlay: true }, '#register');
    if (!authOpen) clearPanels();
    setRegistrationRulePath(null);
    setRegistrationPath(path);
    setAuthOpen(false);
    setNavHidden(false);
  }

  function openRegistrationRules(path: string) {
    if (!registrationPath || authOpen || contentLink) return;
    const url = new URL(path, 'https://openorigin.link');
    if (url.origin !== 'https://openorigin.link') { showContentLink(url.href); return; }
    const target = url.pathname + url.search + url.hash;
    pushScreen({ ...screenState(), ooRegistrationRule: target }, '#registration-rules');
    setRegistrationRulePath(target);
  }

  function openThread(path: string) {
    if (threadPath !== path) pushScreen({ ...screenState(), ...clearedScreens, ooThread: path }, '#conversation');
    clearPanels(true);
    setThreadPath(path);
    setAuthOpen(false);
    setNavHidden(false);
  }

  function openInboxItem(path: string) {
    const url = new URL(path, 'https://openorigin.link');
    if (url.pathname === '/notice' && url.searchParams.get('view') === 'letters') openThread(path);
    else if (url.pathname === '/notice') openAppPage(path);
    else openForumPage(path);
  }

  function openContent(path: string) {
    showContentLink(path);
  }

  function registrationLogin() {
    const returnToLogin = history.state?.ooRegistrationFromAuth === true;
    setRegistrationPath(null);
    setHome(previous => previous ? { ...previous, user: null } : previous);
    setAuthOpen(true);
    if (returnToLogin) history.back();
    else history.replaceState({ ...screenState(), ooRegister: null }, '', '#login');
  }

  function registrationSuccess() {
    if (authFinishing.current) return;
    const steps = history.state?.ooRegistrationFromAuth ? -2 : -1;
    setRegistrationPath(null);
    setAuthOpen(false);
    if (history.state?.ooRegistrationOverlay) {
      authFinishing.current = true;
      authDestination.current = afterLogin;
      history.go(steps);
    } else {
      history.replaceState({ ...screenState(), ooRegister: null, ooRegistrationOverlay: false }, '', currentScreenHash());
      setQueuedAuthPath(afterLogin);
    }
    setAfterLogin(undefined);
    refreshAfterAuth();
  }

  function changeFeed(mode: FeedMode) {
    setFirstPagePath(undefined);
    setFeedMode(mode);
    setQuery('');
    setSearchInput('');
    setSearchFilters(previous => Object.values(previous).some(Boolean) ? {} : previous);
    contentRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  }

  function clearKeyword() {
    setSearchInput('');
    setQuery('');
    setSearchFilters(activeFilters);
    setFirstPagePath(undefined);
    contentRef.current?.scrollTo({ top: 0 });
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const value = searchInput.trim();
    if (!value) clearKeyword();
    else {
      setQuery(value);
      contentRef.current?.scrollTo({ top: 0 });
    }
    setFeedMode('all');
    setFirstPagePath(undefined);
    if (tab !== 'home' && !showingCategoryPosts) { pushScreen({ ...screenState(), ...clearedScreens, ooTab: 'home', ooQuery: value, ooFeed: 'all', ooFirstPage: undefined }, '#home'); setTab('home'); }
    const input = searchRef.current?.querySelector('input');
    input?.blur();
  }

  function applySearch(keyword: string, requested: ForumSearch, board?: number, draft = keyword) {
    const filters = keyword ? requested : activeFilters(requested);
    const state = { ...screenState(), ...clearedScreens, ooTab: 'home', ooSection: board, ooQuery: keyword, ooSearchInput: draft, ooFilters: filters, ooFeed: 'all', ooFirstPage: undefined };
    const filtersChanged = !sameFilters(searchFilters, filters);
    if (tab !== 'home' || selectedSection !== board || query !== keyword || feedMode !== 'all' || firstPagePath || filtersChanged) pushScreen(state, '#home');
    else history.replaceState(state, '', '#home');
    clearPanels();
    setFiltersOpen(false);
    setFirstPagePath(undefined);
    if (filtersChanged) setSearchFilters(filters);
    setSearchInput(draft);
    setQuery(keyword);
    setSelectedSection(board);
    setFeedMode('all');
    setTab('home');
    contentRef.current?.scrollTo({ top: 0 });
  }

  async function morePosts() {
    if (!canPage || loadingMore || refreshController.current || loadMoreController.current || !postPage?.nextUrl) return;
    const controller = new AbortController();
    loadMoreController.current = controller;
    setLoadingMore(true);
    setMoreError('');
    try {
      const request = { ...feedRequest, page: postPage.paths.size + 1, nextUrl: postPage.nextUrl };
      const result = await loadPosts(request, controller.signal);
      if (controller.signal.aborted) return;
      setPostPage(mergePage(postPage.nextUrl, result, postPage));
    } catch (error) {
      if (!controller.signal.aborted) setMoreError(messageFrom(error));
    } finally {
      if (loadMoreController.current === controller) {
        loadMoreController.current = null;
        setLoadingMore(false);
      }
    }
  }

  function renderCommunityPage(pagePath: string, pageActive: boolean) {
    if (new URL(pagePath, 'https://openorigin.link').pathname === '/__openorigin_app__/language') return <LanguagePage onBack={() => closeScreen('page')} />;
    if (isAiNewsPath(pagePath)) return <AiNewsPage key={pagePath} path={pagePath} user={user ?? null} active={pageActive} onBack={() => closeScreen('page')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} onDownload={downloadForumFile} />;
    if (new URL(pagePath, 'https://openorigin.link').pathname === forumRoutes.treasure) return <TreasurePage data={home?.treasure} loading={homeLoading} error={homeError} filters={treasureFilters} onFiltersChange={setTreasureFilters} onBack={() => closeScreen('page')} onRefresh={() => setHomeRequest({ afterAuth: false })} onNavigate={openContent} />;
    const source = new URL(pagePath, FORUM_ORIGIN);
    const openSection = (destination: string) => {
      const target = new URL(destination, FORUM_ORIGIN);
      if (target.origin === FORUM_ORIGIN && (source.pathname === '/notice' || source.pathname === '/account' && target.searchParams.get('view') === 'staff') &&
          target.pathname === '/notice' && target.searchParams.get('view') !== 'letters') {
        openAppPage(destination);
      } else openContent(destination);
    };
    // Only controls from parsed navigation groups can replace the current entry.
    // A notification body may open another /notice URL which is a real detail.
    const selectSection = (destination: string) => {
      if (backPending.current || !pageActive) return;
      const target = new URL(destination, FORUM_ORIGIN);
      if (target.origin !== FORUM_ORIGIN || target.pathname !== source.pathname ||
          (source.pathname === '/user' && target.searchParams.get('identity') !== source.searchParams.get('identity'))) {
        openSection(destination);
        return;
      }
      const route = resolveAppDestination(destination, source.pathname === '/notice' && target.searchParams.get('view') === 'letters' ? undefined : 'page');
      if (route.kind === 'inbox' && tab === 'messages' && !history.state?.ooParentIsPanel && appHistoryDepth() > 0) {
        closeScreen('page', route.inbox);
        return;
      }
      if (route.kind !== 'page') { openContent(destination); return; }
      source.searchParams.sort();
      target.searchParams.sort();
      if (source.href === target.href) return;
      history.replaceState({ ...screenState(), ooPage: route.path }, '', '#page');
      setPagePath(route.path);
    };
    return <ForumPage path={pagePath} user={user ?? null} active={pageActive} onBack={() => closeScreen('page')} onLogin={() => requestLogin(undefined, true)} onNavigate={openSection} onSelectSection={selectSection} onDownload={downloadForumFile} />;
  }
  const pageLayers = [
    ...(pagePath ? [{ path: pagePath, layer: pageLayer, covered: false }] : []),
    ...(coveredPage ? [{ ...coveredPage, covered: true }] : []),
  ];
  // A missing parent must not expose the bottom tab before popstate restores it.
  const settle = history.state?.ooParentIsPanel && !coveredPage && closingScreen !== 'auth' && closingScreen !== 'registration-rules';
  const searchBar = {
    value: searchInput, onValue: setSearchInput, onClear: clearKeyword, onSubmit: search, formRef: searchRef,
    onFilters: () => { setFiltersOpen(true); setNavHidden(false); },
  };
  function backToBoards() {
    if (history.state?.ooFromBoardList && appHistoryDepth() > 0) {
      if (!backPending.current) { backPending.current = true; history.back(); }
    } else {
      // A shortcut opened the board directly. Do not push a second board list.
      navigate('categories', undefined, { replace: true });
    }
  }

  function selectTab(next: Tab) {
    if (next !== tab) { setBoardLookup(null); navigate(next); return; }
    if (showingCategoryPosts) { backToBoards(); return; }
    // Reselecting the active tab should not discard a search or the current sort.
    contentRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    setNavHidden(false);
  }

  const rootCovered = Boolean(readerPath || threadPath || pagePath || localScreen || registrationPath)
    && !closingScreen && !editorPath;

  return (
    <NoticeReadProvider owner={homeRequest.afterAuth && (homeLoading || homeError) ? undefined : user?.profileUrl}>
    <VisitedTopicsProvider profile={home && !(homeRequest.afterAuth && (homeLoading || homeError)) ? user?.profileUrl ?? null : undefined}>
    <KonstaApp theme="material" dark safeAreas={false} className="oo-app">
      <Page data-root-covered={rootCovered || undefined} className={`oo-page${restored ? ' is-restored' : ''}${settle ? ' oo-settle-back' : ''}`}>
        <header ref={topbarRef} hidden={tab === 'profile'} inert={overlayOpen} aria-hidden={overlayOpen} className="oo-topbar">
          {tab === 'home' && <CommunityHeader {...searchBar} feed={isSearching ? undefined : feedMode} onFeed={changeFeed} />}
          {tab === 'categories' && <Navbar className="oo-navbar" title={t('发现板块')} titleClassName="oo-nav-title"
            left={showingCategoryPosts ? <Button clear inline className="oo-icon-button" aria-label={t("返回全部板块")} onClick={backToBoards}><ArrowLeft size={23} /></Button> : undefined}
            />}
          {!online && !(showingFeed && !displayedPosts.length) && !(tab === 'categories' && !showingFeed && !sections.length) && <div className="oo-network" role="status"><WifiOff size={15} />{t("网络已断开，连接后会自动刷新")}</div>}
        </header>

        <main inert={overlayOpen} aria-hidden={overlayOpen} ref={contentRef} className={`oo-main oo-main-${tab}`} onScroll={() => { const y = contentRef.current?.scrollTop || 0; const delta = y - lastScroll.current; const atEnd = contentRef.current && y + contentRef.current.clientHeight >= contentRef.current.scrollHeight - 2; if (atEnd || y <= 100) setNavHidden(false); else if (Math.abs(delta) > 5) setNavHidden(delta > 0); lastScroll.current = y; }} {...pull.bindings}>
          <div className="oo-tab-enter" key={`${tab}-${selectedSection ?? 0}`} >
          {pull.indicator}

          {tab === 'home' && !isSearching && automatic.notice && <UpdateNotice version={automatic.notice}
            onOpen={() => { automatic.dismiss(); openContent('/__openorigin_app__/about'); }} onDismiss={automatic.dismiss} />}
          {tab === 'home' && !isSearching && <CommunityHighlights home={home} scrollPosition={boardScroll} onSection={id => navigate('categories', id)} />}

          {showingFeed && <section className="oo-feed" aria-label={t("社区帖子")}>
            {showingCategoryPosts && section && <div className="oo-category-intro"><SectionIcon section={section} /><div><h1>{section.name}</h1><p>{section.description || '在这里交流经验、分享发现。'}</p></div></div>}

            {showingCategoryPosts && <CommunityHeader {...searchBar} feed={isSearching ? undefined : feedMode} onFeed={changeFeed} placeholder={section ? `${t('搜索')}${section.name}` : t('搜索帖子、技术与灵感')} />}
            <FeedTools key={postsPath(feedRequest)} controls={postPage || {}} open={openForumPage}>
              {isSearching ? <div className="oo-feed-heading">
              <div className="oo-query-heading"><h2>{t("搜索结果")}</h2>{query && <span>“<bdi>{query}</bdi>”</span>}</div>
            </div> : !showingCategoryPosts && <div className="oo-feed-heading"><h2>{section?.name || t('社区动态')}</h2></div>}

            </FeedTools>
            {isSearching && <AppliedFilters sections={sections} value={searchFilters} query={query} section={selectedSection} onApply={(keyword, filters, board) => applySearch(keyword, filters, board, searchInput)} />}
            {online && postsError && <div className="oo-error" role="alert"><AlertCircle size={18} /><span>{postsError}</span><button type="button" onClick={() => setPostsRevision(value => value + 1)}>{t("重试")}</button></div>}
            {!online && !displayedPosts.length
              ? <EmptyState icon={WifiOff} title="暂时没有网络" detail="重新联网后会自动获取帖子，搜索内容和筛选条件不会丢失。" />
              : postsLoading && !postPage ? <LoadingPosts /> : displayedPosts.length > 0 ? <div className="oo-post-list">{displayedPosts.map((post) => <FeedPostCard key={post.href} post={post} sectionName={post.fallbackSectionId ? sectionNames.get(post.fallbackSectionId) : undefined} onOpen={openFeedPost} onShare={shareForumPage} />)}</div> : !postsError && !postPage?.nextUrl && <EmptyState title={isSearching ? '还没有找到相关帖子' : '这里还没有帖子'} detail={isSearching ? '可以换个关键词，或调整筛选条件。' : '刷新后重新读取社区内容。'} action={isSearching ? '调整筛选' : '刷新帖子'} onAction={isSearching ? searchBar.onFilters : () => setPostsRevision(value => value + 1)} />}
            {moreError ? <div className="oo-error" role="alert"><AlertCircle size={18} /><span>{moreError}</span><button type="button" disabled={!online} onClick={morePosts}>{t("重试")}</button></div>
              : postPage?.nextUrl && <FeedTail rootRef={contentRef} nextUrl={postPage.nextUrl} enabled={canPage} loading={loadingMore} onLoad={morePosts} />}
            {displayedPosts.length > 0 && !postPage?.nextUrl && <div className="oo-feed-end"><span>{t("保持好奇，继续分享。")}</span></div>}
          </section>}

          {tab === 'categories' && !showingCategoryPosts && <section className="oo-categories">
            <CommunityShortcuts onOpen={openForumPage} />
            {home && <DiscoverUpdates home={home} open={openForumPage} />}
            <div className="oo-board-heading">
              {boardLookup === null ? <>
                <h1>{t('全部板块')}{sections.length > 0 && <small>{sections.length}</small>}</h1>
                {sections.length > 0 && <button type="button" onClick={() => setBoardLookup('')}><Search size={17} />{t('查找板块')}</button>}
              </> : <>
                <label>
                  <Search size={18} aria-hidden="true" />
                  <input type="search" autoFocus aria-label={t('查找板块')} placeholder={t('按板块名或简介查找')}
                    autoComplete="off" value={boardLookup} onChange={e => setBoardLookup(e.target.value)}
                    onKeyDown={e => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Escape') setBoardLookup(null);
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }} />
                </label>
                <button type="button" onClick={() => setBoardLookup(null)}><X size={17} />{t('取消')}</button>
              </>}
            </div>
            {boardLookup !== null && <span role="status" className="sr-only">{t('板块')} {visibleSections.length} / {sections.length}</span>}
            {online && homeError && <div className="oo-error" role="alert"><AlertCircle size={18} /><span>{homeError}</span><button type="button" onClick={refresh}>{t("重试")}</button></div>}
            {!online && !sections.length ? <EmptyState icon={WifiOff} title="暂时没有网络" detail="重新联网后会自动获取板块。" />
              : homeLoading && sections.length === 0 ? <LoadingPosts /> : sections.length > 0 && !visibleSections.length
              ? <EmptyState icon={Search} title="没有匹配的板块" detail="可搜索板块名称或简介中的关键词。" action="清空搜索" onAction={() => setBoardLookup('')} />
              : sections.length > 0 ? <div className="oo-category-grid">{visibleSections.map((item) => <button className="oo-category-card" key={item.id} type="button" onClick={() => navigate('categories', item.id)}><div className="oo-category-card-top"><SectionIcon section={item} /><h2>{item.name}</h2><ChevronRight size={17} /></div><p>{item.description || '发现更多交流与分享'}</p><div className="oo-category-meta">{item.postCount !== undefined && <span className="oo-category-count">{item.postCount.toLocaleString('zh-CN')} {t("篇帖子")}</span>}{item.lastUpdated && <span className="oo-category-updated">{item.lastUpdated}</span>}</div></button>)}</div> : !homeError && <EmptyState icon={Layers3} title={t("暂未取得板块信息")} detail="连接社区后，这里会显示网站的全部板块。" action="重新读取板块" onAction={refresh} />}
          </section>}

          {tab === 'messages' && <MessageCenter rootRef={contentRef} active={foreground && online && !overlayOpen} refreshRevision={messageRefresh} onRefreshComplete={finishMessageRefresh} user={user ?? null} onLogin={() => requestLogin('/notice', true)} initialKind={messageKind} onKindChange={setMessageKind} onOpenThread={openInboxItem} />}

          {tab === 'profile' && <ProfileCenter user={user ?? null} onLogin={requestLogin} onOpen={openForumPage} appearance={appearance} onAppearance={setAppearance} />}
          </div>
        </main>
        {readerPath && <div className={`oo-screen-enter${closingScreen === 'post' ? ' is-closing' : ''}`} key={readerPath} inert={authOpen || Boolean(registrationPath) || Boolean(threadPath)} aria-hidden={authOpen || Boolean(registrationPath) || Boolean(threadPath)}>
          <ScreenRecovery key={readerPath} onBack={() => closeScreen('post')}>
            <PostReader path={readerPath} user={user ?? null} online={online} active={foreground && !authOpen && !registrationPath && !contentLink && !threadPath && closingScreen !== 'post'} onBack={() => closeScreen('post')} onLogin={() => requestLogin(undefined, true)} />
          </ScreenRecovery>
        </div>}
        {threadPath && <div className={`oo-screen-enter${closingScreen === 'thread' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath)} aria-hidden={authOpen || Boolean(registrationPath)}>
          <ScreenRecovery key={threadPath} onBack={() => closeScreen('thread')}>
            <MessageThread path={threadPath} user={user ?? null} active={foreground && !authOpen && !registrationPath && !contentLink && closingScreen !== 'thread'} onBack={() => closeScreen('thread')} onLogin={() => requestLogin(undefined, true)} />
          </ScreenRecovery>
        </div>}
        {pageLayers.map(({ path, layer, covered }) => {
          const inactive = covered || authOpen || Boolean(registrationPath || contentLink);
          return <div key={layer} className={`oo-screen-enter${covered ? ' oo-covered-page' : closingScreen === 'page' ? ' is-closing' : ''}`}
            inert={inactive} aria-hidden={inactive}>
              {/* Replacing a filter or cursor must preserve the list and scroll position in this layer. */}
              <ScreenRecovery onBack={() => closeScreen('page')}>{renderCommunityPage(path, !inactive)}</ScreenRecovery>
            </div>;
        })}
        {editorPath && <div className={`oo-screen-enter oo-screen-modal${closingScreen === 'editor' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath || contentLink)} aria-hidden={authOpen || Boolean(registrationPath || contentLink)}>
          <ScreenRecovery key={editorPath} onBack={() => closeScreen('editor')}>
            <PostEditor key={editorPath} path={editorPath} user={user ?? null} active={!authOpen && !registrationPath && !contentLink} onBack={() => closeScreen('editor')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} />
          </ScreenRecovery>
        </div>}
        {localScreen && <div className={`oo-screen-enter${closingScreen === 'local' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath)} aria-hidden={authOpen || Boolean(registrationPath)}>
          <ScreenRecovery key={localScreen} onBack={() => closeScreen('local')}>
            {localScreen === 'about' ? <AboutApp notificationCheck={notificationCheck} automatic={automatic} onBack={() => closeScreen('local')} /> : localScreen === 'wallet' ? <WalletPage user={user ?? null} active={!authOpen && !registrationPath && !contentLink} onBack={() => closeScreen('local')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} /> : <AppPanels screen={localScreen} user={user ?? null} appearance={appearance} onAppearance={setAppearance} onBack={() => closeScreen('local')} onNavigate={openContent} />}
          </ScreenRecovery>
        </div>}
        {registrationPath && <div className={`oo-screen-enter oo-registration-screen${closingScreen === 'registration' ? ' is-closing' : ''}`} style={registrationRulePath ? { zIndex: 65 } : undefined} inert={authOpen || Boolean(registrationRulePath || contentLink)} aria-hidden={authOpen || Boolean(registrationRulePath || contentLink)}>
          <ScreenRecovery key={registrationPath} onBack={() => closeScreen('registration')}>
            <RegistrationPanel key={registrationPath} path={registrationPath} active={!authOpen && !registrationRulePath && !contentLink} onBack={() => closeScreen('registration')} onLogin={registrationLogin} onSuccess={registrationSuccess} onOpen={openAppPage} onOpenRules={openRegistrationRules} />
          </ScreenRecovery>
        </div>}
        {registrationPath && registrationRulePath && <div className={`oo-screen-enter${closingScreen === 'registration-rules' ? ' is-closing' : ''}`} inert={authOpen || Boolean(contentLink)} aria-hidden={authOpen || Boolean(contentLink)}>
          <ScreenRecovery key={registrationRulePath} onBack={() => closeScreen('registration-rules')}>
            <ForumPage key={`registration-rule:${registrationRulePath}`} path={registrationRulePath} user={user ?? null} active={!authOpen && !contentLink} onBack={() => closeScreen('registration-rules')} onLogin={() => requestLogin(undefined, true)} onNavigate={openRegistrationRules} onDownload={downloadForumFile} />
          </ScreenRecovery>
        </div>}
        {authOpen && <div className={`oo-screen-enter oo-auth-screen${closingScreen === 'auth' ? ' is-closing' : ''}`}>
          <ScreenRecovery onBack={() => closeScreen('auth')}>
            <AuthPanel onSuccess={finishLogin} onClose={() => closeScreen('auth')} />
          </ScreenRecovery>
        </div>}

        {filtersOpen && <SearchFilters ref={filtersScreen} sections={sections} value={searchFilters} query={searchInput} section={selectedSection} onClose={dismissFilters} onApply={applySearch} />}
        {contentLink && <ContentLinkSheet ref={linkSheet} key={contentLink} url={contentLink} onClose={dismissLink} />}
        {notification && <div className="oo-app-notification" role="status">{notification}</div>}
        {!overlayOpen && <ForumNavigation active={tab} hidden={navHidden} onNavigate={selectTab} onCreate={() => requestLogin(forumRoutes.create)} />}
      </Page>
    </KonstaApp>
    </VisitedTopicsProvider>
    </NoticeReadProvider>
  );
}


