import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { App as KonstaApp, Button, Navbar, Page, Searchbar } from 'konsta/react';
import { ArrowDown, ArrowLeft, ArrowRight, Bell, BookOpen, Bot, ChevronRight, CircleHelp, Code2, FileText, Gift, Home, Layers3, LoaderCircle, MessageCircle, Monitor, PencilLine, RefreshCw, Search, Server, Settings2, ShieldCheck, Sparkles, UserRound, Video, WifiOff, AlertCircle } from 'lucide-react';
import { forumRoutes, loadHome, loadPosts, type HomeData, type Post, type PostPage, type Section, type ForumSearch } from './lib/forum';
import { openForumPage, openAppPage, shareForumPage, syncNativeTheme, showContentLink, downloadForumFile } from './lib/native';
import { resolveAppDestination } from './lib/app-navigation';
import AuthPanel from './components/AuthPanel';
import MessageCenter from './components/MessageCenter';
import CommunityHeader from './components/CommunityHeader';
import PostReader from './components/PostReader';
import CommunityHighlights from './components/CommunityHighlights';
import CommunityShortcuts from './components/CommunityShortcuts';
import ForumNavigation from './components/ForumNavigation';
import FeedPostCard from './components/FeedPostCard';
import ProfileCenter from './components/ProfileCenter';
import SearchFilters from './components/SearchFilters';
import type { MessageKind } from './lib/messages';
import RegistrationPanel from './components/RegistrationPanel';
import MessageThread from './components/MessageThread';
import ForumPage from './components/ForumPage';
import PostEditor from './components/PostEditor';
import AppPanels, { ContentLinkSheet } from './components/AppPanels';
import AboutApp from './components/AboutApp';
import AiNewsPage from './components/AiNewsPage';
import { isAiNewsPath } from './lib/ai-news';
import TreasurePage, { type TreasureFilters } from './components/TreasurePage';
import LanguagePage from './components/LanguagePage';
import { useUiText } from './lib/ui-language';
import WalletPage from './components/WalletPage';
import { useForumActivity } from './lib/use-activity';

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

const sectionIcons: Record<number, typeof Home> = {
  1: Bot, 2: ShieldCheck, 3: Code2, 4: Server, 5: Gift, 6: MessageCircle,
  7: PencilLine, 8: Video, 9: AlertCircle, 10: Sparkles, 11: Monitor,
  12: CircleHelp, 13: BookOpen,
};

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

function messageFrom(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return '连接社区时遇到问题，请稍后重试。';
}

function Avatar({ name, src, large = false }: { name: string; src?: string; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <span className={`oo-avatar${large ? ' oo-avatar-large' : ''}`} aria-hidden="true">
      {src && !failed ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : name.trim().slice(0, 1).toUpperCase() || <UserRound size={large ? 26 : 14} />}
    </span>
  );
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
  const [homeRevision, setHomeRevision] = useState(0);
  const [posts, setPosts] = useState<Post[]>([]);
  const [postPage, setPostPage] = useState<PostPage | null>(null);
  const [postsLoading, setPostsLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [postsError, setPostsError] = useState('');
  const [postsRevision, setPostsRevision] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [searchInput, setSearchInput] = useState<string>(typeof history.state?.ooSearchInput === 'string' ? history.state.ooSearchInput : '');
  const [query, setQuery] = useState<string>(typeof history.state?.ooQuery === 'string' ? history.state.ooQuery : '');
  const [feedMode, setFeedMode] = useState<FeedMode>(['all','replies','day','hot','heat','featured'].includes(history.state?.ooFeed) ? history.state.ooFeed : 'all');
  const [searchFilters, setSearchFilters] = useState<ForumSearch>(history.state?.ooFilters || {});
  const [firstPagePath, setFirstPagePath] = useState<string | undefined>(history.state?.ooFirstPage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [messageKind, setMessageKind] = useState<MessageKind>(['notifications', 'letters', 'staff'].includes(history.state?.ooMessageKind) ? history.state.ooMessageKind : 'notifications');
  const [navHidden, setNavHidden] = useState(false);
  const lastScroll = useRef(0);
  const tabScroll = useRef(new Map<string, number>());
  const [authOpen, setAuthOpen] = useState(window.location.hash === '#login');
  const [afterLogin, setAfterLogin] = useState<string | undefined>();
  const authFinishing = useRef(false);
  const authDestination = useRef<string | undefined>(undefined);
  const [queuedAuthPath, setQueuedAuthPath] = useState<string | undefined>();
  const nativeReady = useRef(false);
  const [readerPath, setReaderPath] = useState<string | null>(() => typeof history.state?.ooReader === 'string' ? history.state.ooReader : null);
  const [registrationPath, setRegistrationPath] = useState<string | null>(() => typeof history.state?.ooRegister === 'string' ? history.state.ooRegister : window.location.hash === '#register' ? '/register' : null);
  const [registrationRulePath, setRegistrationRulePath] = useState<string | null>(() => typeof history.state?.ooRegistrationRule === 'string' ? history.state.ooRegistrationRule : null);
  const [threadPath, setThreadPath] = useState<string | null>(() => typeof history.state?.ooThread === 'string' ? history.state.ooThread : null);
  const [pagePath, setPagePath] = useState<string | null>(() => history.state?.ooPage || null);
  const [editorPath, setEditorPath] = useState<string | null>(() => history.state?.ooEditor || null);
  const [localScreen, setLocalScreen] = useState<'settings' | 'tools' | 'about' | 'wallet' | null>(() => history.state?.ooLocal || null);
  const [closingScreen, setClosingScreen] = useState<Screen | null>(null);
  const [notification, setNotification] = useState('');
  const [contentLink, setContentLink] = useState<string | null>(null);
  const exitTimer = useRef<number | undefined>(undefined);
  const backPending = useRef(false);
  const [appearance, setAppearance] = useState<Appearance>(initialAppearance);
  const [treasureFilters, setTreasureFilters] = useState<TreasureFilters>({ query: '', extension: '' });
  const [online, setOnline] = useState(navigator.onLine);
  const [pullDistance, setPullDistance] = useState(0);
  const contentRef = useRef<HTMLElement>(null);
  const pullStart = useRef<number | null>(null);
  const loadMoreController = useRef<AbortController | null>(null);
  const searchRef = useRef<HTMLFormElement>(null);

  const sections = home?.sections ?? [];
  const section = sections.find((item) => item.id === selectedSection);
  const user = home?.user;
  useForumActivity(user?.profileUrl);
  useEffect(() => { setTreasureFilters({ query: '', extension: '' }); }, [user?.profileUrl]);
  const showingCategoryPosts = tab === 'categories' && selectedSection !== undefined;
  const showingFeed = tab === 'home' || showingCategoryPosts;
  const displayedPosts = posts;
  const displayLoading = postsLoading;
  const displayError = postsError;
  const isSearching = Boolean(query || Object.values(searchFilters).some(Boolean));
  const overlayOpen = authOpen || Boolean(readerPath || registrationPath || threadPath || pagePath || editorPath || localScreen || contentLink) || filtersOpen;
  const screenState = () => ({ ooReader: readerPath, ooRegister: registrationPath, ooRegistrationRule: registrationRulePath, ooThread: threadPath, ooPage: pagePath, ooEditor: editorPath, ooLocal: localScreen, ooTab: tab, ooSection: selectedSection, ooQuery: query, ooSearchInput: searchInput, ooFilters: searchFilters, ooFeed: feedMode, ooFirstPage: firstPagePath, ooMessageKind: messageKind, ooDepth: appHistoryDepth(), ooAuthOverlay: authOpen && history.state?.ooAuthOverlay === true, ooRegistrationFromAuth: Boolean(registrationPath) && history.state?.ooRegistrationFromAuth === true, ooRegistrationOverlay: Boolean(registrationPath) && history.state?.ooRegistrationOverlay === true });
  const clearedScreens = { ooReader: null, ooRegister: null, ooRegistrationRule: null, ooThread: null, ooPage: null, ooEditor: null, ooLocal: null };
  const currentScreenHash = () => registrationRulePath ? '#registration-rules' : localScreen ? `#${localScreen}` : editorPath ? '#editor' : pagePath ? '#page' : threadPath ? '#conversation' : readerPath ? `#post/${new URL(readerPath, 'https://openorigin.link').searchParams.get('id')}` : `#${tab}${selectedSection === undefined ? '' : `/${selectedSection}`}`;
  function clearPanels() {
    setReaderPath(null); setRegistrationPath(null); setRegistrationRulePath(null); setThreadPath(null); setPagePath(null); setEditorPath(null); setLocalScreen(null);
    setAuthOpen(false); setClosingScreen(null); setContentLink(null); setNavHidden(false);
    window.clearTimeout(exitTimer.current);
    exitTimer.current = undefined;
    backPending.current = false;
  }
  function pushScreen(state: Record<string, unknown>, hash: string) {
    const depth = appHistoryDepth();
    history.replaceState(screenState(), '', window.location.href);
    history.pushState({ ...state, ooDepth: depth + 1 }, '', hash);
  }

  const refresh = useCallback(() => {
    setHomeRevision((value) => value + 1);
    setPostsRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setHomeLoading(true);
    setHomeError('');
    loadHome(controller.signal).then(setHome).catch((error) => {
      if (!controller.signal.aborted) setHomeError(messageFrom(error));
    }).finally(() => { if (!controller.signal.aborted) setHomeLoading(false); });
    return () => controller.abort();
  }, [homeRevision]);

  useEffect(() => {
    const controller = new AbortController();
    loadMoreController.current?.abort();
    setLoadingMore(false);
    setPostsLoading(true);
    setPostsError('');
    setPageNumber(1);
    setPostPage(null);
    setPosts([]);
    loadPosts({ section: selectedSection, query: query || undefined, page: 1, nextUrl: firstPagePath, order: feedMode === 'all' ? undefined : feedMode, filters: searchFilters }, controller.signal).then((result) => {
      setPosts(result.posts);
      setPostPage(result);
    }).catch((error) => {
      if (!controller.signal.aborted) setPostsError(messageFrom(error));
    }).finally(() => { if (!controller.signal.aborted) setPostsLoading(false); });
    return () => controller.abort();
  }, [selectedSection, query, postsRevision, feedMode, searchFilters, firstPagePath]);

  function requestLogin(path?: string, force = false) {
    if (user && !force) { if (path) openForumPage(path); return; }
    if (force) setHome(previous => previous ? { ...previous, user: null } : previous);
    setAfterLogin(path);
    if (!authOpen) pushScreen({ ...screenState(), ooAuthOverlay: true }, '#login');
    setAuthOpen(true);
    contentRef.current?.scrollTo({ top: 0 });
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
    refresh();
  }

  function closeScreen(screen: Screen) {
    if (backPending.current) return;
    backPending.current = true;
    if (screen === 'auth') setAfterLogin(undefined);
    setClosingScreen(screen);
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300;
    exitTimer.current = window.setTimeout(() => {
      exitTimer.current = undefined;
      // popstate restores the complete parent screen in one render.
      if (appHistoryDepth() > 0) history.back();
      else navigate(tab, selectedSection, { replace: true });
    }, duration);
  }

  useEffect(() => () => window.clearTimeout(exitTimer.current), []);

  useEffect(() => {
    if (home?.user && authOpen) {
      finishLogin();
    }
  }, [home?.user, authOpen, afterLogin, tab, selectedSection, readerPath, threadPath, registrationPath]);

  useEffect(() => {
    const onPopState = () => {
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
      setSelectedSection(next.section);
      setQuery(typeof history.state?.ooQuery === 'string' ? history.state.ooQuery : '');
      setSearchInput(typeof history.state?.ooSearchInput === 'string' ? history.state.ooSearchInput : '');
      setSearchFilters(history.state?.ooFilters || {});
      setFeedMode(['all','replies','day','hot','heat','featured'].includes(history.state?.ooFeed) ? history.state.ooFeed : 'all');
      setMessageKind(['notifications', 'letters', 'staff'].includes(history.state?.ooMessageKind) ? history.state.ooMessageKind : 'notifications');
      if (authFinishing.current) {
        authFinishing.current = false;
        setQueuedAuthPath(authDestination.current);
        authDestination.current = undefined;
      }
    };
    const onResume = () => refresh();
    const onOnline = () => { setOnline(true); refresh(); };
    const onOffline = () => setOnline(false);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('openorigin:resume', onResume);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('openorigin:resume', onResume);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      loadMoreController.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      event.preventDefault();
      const { path, mode } = (event as CustomEvent<{ path: string; mode?: string }>).detail;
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
        clearPanels(); setReaderPath(destination.path);
      } else if (destination.kind === 'editor') {
        pushScreen({ ...next, ooEditor: destination.path }, '#editor');
        clearPanels(); setEditorPath(destination.path);
      } else if (destination.kind === 'page') {
        pushScreen({ ...next, ooPage: destination.path }, '#page');
        clearPanels(); setPagePath(destination.path);
      } else if (destination.kind === 'local') {
        pushScreen({ ...next, ooLocal: destination.screen }, `#${destination.screen}`);
        clearPanels(); setLocalScreen(destination.screen);
      }
    };
    const onBack = (event: Event) => {
      if (!overlayOpen && selectedSection === undefined && !isSearching && !firstPagePath && tab === 'home' && appHistoryDepth() === 0) return;
      // Android needs a synchronous acknowledgement; the active screen may then protect a draft.
      event.preventDefault();
      queueMicrotask(() => {
        if ((event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen) return;
        if (contentLink) setContentLink(null);
        else if (filtersOpen) setFiltersOpen(false);
        else if (registrationRulePath && authOpen) closeScreen('auth');
        else if (registrationRulePath) closeScreen('registration-rules');
        else if (registrationPath) closeScreen('registration');
        else if (authOpen) closeScreen('auth');
        else if (editorPath) closeScreen('editor');
        else if (pagePath) closeScreen('page');
        else if (localScreen) closeScreen('local');
        else if (threadPath) closeScreen('thread');
        else if (readerPath) closeScreen('post');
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
  }, [tab, selectedSection, query, authOpen, user, readerPath, closingScreen, filtersOpen, registrationPath, registrationRulePath, threadPath, pagePath, editorPath, localScreen, firstPagePath, searchFilters, searchInput, feedMode, messageKind, contentLink, overlayOpen]);

  useEffect(() => {
    if (!queuedAuthPath || authOpen || registrationPath) return;
    const path = queuedAuthPath;
    setQueuedAuthPath(undefined);
    openForumPage(path);
  }, [queuedAuthPath, authOpen, registrationPath]);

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
      const state = { ...screenState(), ...clearedScreens, ooTab: next, ooSection: nextSection, ooQuery: '', ooSearchInput: '', ooFilters: {}, ooFeed: 'all', ooFirstPage: undefined, ooMessageKind: options.inbox ?? messageKind };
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
    clearPanels();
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
    refresh();
  }

  function changeFeed(mode: FeedMode) {
    setFirstPagePath(undefined);
    setFeedMode(mode);
    setQuery('');
    setSearchInput('');
    setSearchFilters(previous => Object.values(previous).some(Boolean) ? {} : previous);
    contentRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const value = searchInput.trim();
    setQuery(value);
    setFeedMode('all');
    setFirstPagePath(undefined);
    if (tab !== 'home' && !showingCategoryPosts) { pushScreen({ ...screenState(), ...clearedScreens, ooTab: 'home', ooQuery: value, ooFeed: 'all', ooFirstPage: undefined }, '#home'); setTab('home'); }
    const input = searchRef.current?.querySelector('input');
    input?.blur();
  }

  function applySearch(keyword: string, filters: ForumSearch, board?: number) {
    const state = { ...screenState(), ...clearedScreens, ooTab: 'home', ooSection: board, ooQuery: keyword, ooSearchInput: keyword, ooFilters: filters, ooFeed: 'all', ooFirstPage: undefined };
    const filtersChanged = (['author', 'level', 'attach', 'scope'] as const).some(key => (searchFilters[key] || '') !== (filters[key] || ''));
    if (tab !== 'home' || selectedSection !== board || query !== keyword || feedMode !== 'all' || firstPagePath || filtersChanged) pushScreen(state, '#home');
    else history.replaceState(state, '', '#home');
    clearPanels();
    setFiltersOpen(false);
    setFirstPagePath(undefined);
    setSearchFilters(filters);
    setSearchInput(keyword);
    setQuery(keyword);
    setSelectedSection(board);
    setFeedMode('all');
    setTab('home');
    contentRef.current?.scrollTo({ top: 0 });
  }

  async function morePosts() {
    if (loadingMore || !postPage?.hasNext) return;
    const controller = new AbortController();
    loadMoreController.current = controller;
    setLoadingMore(true);
    setPostsError('');
    try {
      const result = await loadPosts({ section: selectedSection, query: query || undefined, page: pageNumber + 1, nextUrl: postPage.nextUrl, order: feedMode === 'all' ? undefined : feedMode, filters: searchFilters }, controller.signal);
      if (controller.signal.aborted) return;
      setPosts((previous) => {
        const keys = new Set(previous.map((post) => post.href));
        return [...previous, ...result.posts.filter((post) => !keys.has(post.href))];
      });
      setPostPage(result);
      setPageNumber((value) => value + 1);
    } catch (error) {
      if (!controller.signal.aborted) setPostsError(messageFrom(error));
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  function renderCommunityPage() {
    if (!pagePath) return null;
    const pageActive = !authOpen && !registrationPath && !contentLink;
    if (new URL(pagePath, 'https://openorigin.link').pathname === '/__openorigin_app__/language') return <LanguagePage onBack={() => closeScreen('page')} />;
    if (isAiNewsPath(pagePath)) return <AiNewsPage key={pagePath} path={pagePath} user={user ?? null} active={pageActive} onBack={() => closeScreen('page')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} onDownload={downloadForumFile} />;
    if (new URL(pagePath, 'https://openorigin.link').pathname === forumRoutes.treasure) return <TreasurePage data={home?.treasure} loading={homeLoading} error={homeError} filters={treasureFilters} onFiltersChange={setTreasureFilters} onBack={() => closeScreen('page')} onRefresh={() => setHomeRevision(value => value + 1)} onNavigate={openContent} />;
    return <ForumPage key={pagePath} path={pagePath} user={user ?? null} active={pageActive} onBack={() => closeScreen('page')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} onDownload={downloadForumFile} />;
  }
  const title = authOpen ? '登录 openorigin' : tab === 'home' ? 'openorigin' : tab === 'categories' ? section?.name || '发现板块' : tab === 'messages' ? '消息' : '我的';

  return (
    <KonstaApp theme="material" dark safeAreas={false} className="oo-app">
      <Page className="oo-page">
        <header hidden={tab === 'profile'} inert={overlayOpen} aria-hidden={overlayOpen} className="oo-topbar">
          {tab === 'home' ? <CommunityHeader value={searchInput} onValue={setSearchInput} onClear={() => {setSearchInput('');setQuery('');setFirstPagePath(undefined);}} onSubmit={search} formRef={searchRef} feed={feedMode} onFeed={changeFeed} onProfile={() => navigate('profile')} onCreate={() => requestLogin(forumRoutes.create)} onMessages={() => navigate('messages')} onCategories={() => navigate('categories')} avatar={user?.avatar} userName={user?.name} /> : <Navbar className="oo-navbar" title={t(title)} titleClassName="oo-nav-title" left={showingCategoryPosts ? <Button clear inline className="oo-icon-button" aria-label={t("返回全部板块")} onClick={() => navigate('categories')}><ArrowLeft size={23} /></Button> : undefined} right={<div className="oo-top-actions">{tab !== 'messages' && <Button clear inline className="oo-icon-button" aria-label={t("刷新社区内容")} onClick={refresh}><RefreshCw size={19} /></Button>}<Button clear inline className="oo-icon-button" aria-label={user ? `个人中心：${user.name}` : '个人中心'} onClick={() => navigate('profile')}><Avatar name={user?.name || ''} src={user?.avatar} /></Button></div>} />}
          {!online && <div className="oo-network" role="status"><WifiOff size={15} />{t("网络已断开，连接后会自动刷新")}</div>}
        </header>

        <main inert={overlayOpen} aria-hidden={overlayOpen} ref={contentRef} className={`oo-main oo-main-${tab}`} onScroll={() => { const y = contentRef.current?.scrollTop || 0; const delta = y - lastScroll.current; if (Math.abs(delta) > 5) setNavHidden(y > 100 && delta > 0); lastScroll.current = y; }} onTouchStart={(event) => { pullStart.current = showingFeed && (contentRef.current?.scrollTop ?? 0) <= 0 ? event.touches[0].clientY : null; }} onTouchMove={(event) => { if (pullStart.current !== null) setPullDistance(Math.max(0, Math.min(90, (event.touches[0].clientY - pullStart.current) * 0.45))); }} onTouchEnd={() => { if (pullDistance >= 60) refresh(); pullStart.current = null; setPullDistance(0); }} onTouchCancel={() => { pullStart.current = null; setPullDistance(0); }}>
          <div className="oo-tab-enter" key={`${tab}-${selectedSection ?? 0}`} >
          {pullDistance > 18 && <div className="oo-pull" style={{ height: pullDistance }}><ArrowDown size={17} className={pullDistance >= 60 ? 'oo-pull-ready' : ''} />{pullDistance >= 60 ? '松开刷新' : '下拉刷新'}</div>}

          {tab === 'home' && !isSearching && <CommunityHighlights home={home} onSection={id => navigate('categories', id)} />}

          {showingFeed && <section className="oo-feed" aria-label={t("社区帖子")}>
            {showingCategoryPosts && section && <div className="oo-category-intro"><SectionIcon section={section} /><div><h1>{section.name}</h1><p>{section.description || '在这里交流经验、分享发现。'}</p></div></div>}

            {tab !== 'home' && <form className="oo-search-form" ref={searchRef} onSubmit={search} role="search">
              <label className="sr-only" htmlFor="community-search">{t("搜索社区帖子")}</label>
              <Searchbar component="div" placeholder={section ? `搜索${section.name}帖子` : '搜索帖子、技术与灵感'} value={searchInput} inputId="community-search" onInput={(event) => setSearchInput(event.target.value)} onClear={() => { setSearchInput(''); setQuery(''); setFirstPagePath(undefined); }} clearButtonLabel="清空搜索" className="oo-searchbar" />
              <button type="submit" className="oo-search-submit" aria-label={t("搜索帖子")}><ArrowRight size={20} /></button>
            </form>}

            <div className="oo-feed-heading">
              {query ? <div className="oo-query-heading"><h2>{t("搜索结果")}</h2><span>“{query}”</span></div> : <h2>{section?.name || '社区动态'}</h2>}
              <button className="oo-text-action" type="button" onClick={() => { setFiltersOpen(true); setNavHidden(false); }} aria-label={t("打开完整筛选")}><Settings2 size={16} />{t("筛选")}</button>
            </div>

            {displayError && <div className="oo-error" role="alert"><AlertCircle size={18} /><span>{displayError}</span><button type="button" onClick={() => setPostsRevision((value) => value + 1)}>{t("重试")}</button></div>}
            {displayLoading ? <LoadingPosts /> : displayedPosts.length > 0 ? <div className="oo-post-list">{displayedPosts.map((post) => <FeedPostCard key={post.href} post={post} onOpen={openForumPage} onShare={shareForumPage} />)}</div> : <EmptyState title={query ? '还没有找到相关帖子' : displayError ? '暂时没有载入帖子' : '这里还没有帖子'} detail={query ? '可以换个关键词，或调整筛选条件。' : '刷新后重新读取社区内容。'} action={query ? '调整筛选' : '刷新帖子'} onAction={() => query ? setFiltersOpen(true) : setPostsRevision(value => value + 1)} />}

            {!displayLoading && postPage?.hasNext && <div className="oo-load-more"><Button rounded tonal onClick={morePosts} disabled={loadingMore}>{loadingMore ? <><LoaderCircle className="oo-spin" size={17} />{t("加载中")}</> : <><ArrowDown size={17} />{t("加载更多帖子")}</>}</Button></div>}
            {!displayLoading && displayedPosts.length > 0 && !postPage?.hasNext && <div className="oo-feed-end"><span>{t("保持好奇，继续分享。")}</span></div>}
          </section>}

          {tab === 'categories' && !showingCategoryPosts && <section className="oo-categories">
            <CommunityShortcuts onOpen={openForumPage} />
            <div className="oo-section-heading"><h1>{t("全部板块")}</h1><p>{t("选择感兴趣的话题，与同行者交流。")}</p></div>
            {homeError && <div className="oo-error" role="alert"><AlertCircle size={18} /><span>{homeError}</span><button type="button" onClick={refresh}>{t("重试")}</button></div>}
            {homeLoading && sections.length === 0 ? <LoadingPosts /> : sections.length > 0 ? <div className="oo-category-grid">{sections.map((item) => <button className="oo-category-card" key={item.id} type="button" onClick={() => navigate('categories', item.id)}><div className="oo-category-card-top"><SectionIcon section={item} /><h2>{item.name}</h2><ChevronRight size={17} /></div><p>{item.description || '发现更多交流与分享'}</p><div className="oo-category-meta">{item.postCount !== undefined && <span className="oo-category-count">{item.postCount.toLocaleString('zh-CN')} {t("篇帖子")}</span>}{item.lastUpdated && <span className="oo-category-updated">{item.lastUpdated}</span>}</div></button>)}</div> : <EmptyState icon={Layers3} title={t("暂未取得板块信息")} detail="连接社区后，这里会显示网站的全部板块。" action="重新读取板块" onAction={refresh} />}
          </section>}

          {tab === 'messages' && <MessageCenter user={user ?? null} onLogin={() => requestLogin('/notice', true)} initialKind={messageKind} onKindChange={setMessageKind} onOpenThread={openInboxItem} />}

          {tab === 'profile' && <ProfileCenter user={user ?? null} onLogin={() => requestLogin()} onOpen={openForumPage} appearance={appearance} onAppearance={setAppearance} />}
          </div>
        </main>
        {readerPath && <div className={`oo-screen-enter${closingScreen === 'post' ? ' is-closing' : ''}`} key={readerPath} inert={authOpen || Boolean(registrationPath) || Boolean(threadPath)} aria-hidden={authOpen || Boolean(registrationPath) || Boolean(threadPath)}><PostReader path={readerPath} user={user ?? null} active={!authOpen && !registrationPath && !contentLink} onBack={() => closeScreen('post')} onLogin={() => requestLogin(undefined, true)} /></div>}
        {threadPath && <div className={`oo-screen-enter${closingScreen === 'thread' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath)} aria-hidden={authOpen || Boolean(registrationPath)}><MessageThread path={threadPath} user={user ?? null} active={!authOpen && !registrationPath && !contentLink} onBack={() => closeScreen('thread')} onLogin={() => requestLogin(undefined, true)} onOpenFull={openAppPage} /></div>}
        {pagePath && <div className={`oo-screen-enter${closingScreen === 'page' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath || contentLink)} aria-hidden={authOpen || Boolean(registrationPath || contentLink)}>{renderCommunityPage()}</div>}
        {editorPath && <div className={`oo-screen-enter${closingScreen === 'editor' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath || contentLink)} aria-hidden={authOpen || Boolean(registrationPath || contentLink)}><PostEditor key={editorPath} path={editorPath} user={user ?? null} active={!authOpen && !registrationPath && !contentLink} onBack={() => closeScreen('editor')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} /></div>}
        {localScreen && <div className={`oo-screen-enter${closingScreen === 'local' ? ' is-closing' : ''}`} inert={authOpen || Boolean(registrationPath)} aria-hidden={authOpen || Boolean(registrationPath)}>{localScreen === 'about' ? <AboutApp onBack={() => closeScreen('local')} /> : localScreen === 'wallet' ? <WalletPage user={user ?? null} active={!authOpen && !registrationPath && !contentLink} onBack={() => closeScreen('local')} onLogin={() => requestLogin(undefined, true)} onNavigate={openContent} /> : <AppPanels screen={localScreen} user={user ?? null} appearance={appearance} onAppearance={setAppearance} onBack={() => closeScreen('local')} onNavigate={openContent} />}</div>}
        {registrationPath && <div className={`oo-screen-enter oo-registration-screen${closingScreen === 'registration' ? ' is-closing' : ''}`} style={registrationRulePath ? { zIndex: 65 } : undefined} inert={authOpen || Boolean(registrationRulePath || contentLink)} aria-hidden={authOpen || Boolean(registrationRulePath || contentLink)}><RegistrationPanel key={registrationPath} path={registrationPath} active={!authOpen && !registrationRulePath && !contentLink} onBack={() => closeScreen('registration')} onLogin={registrationLogin} onSuccess={registrationSuccess} onOpen={openAppPage} onOpenRules={openRegistrationRules} /></div>}
        {registrationPath && registrationRulePath && <div className={`oo-screen-enter${closingScreen === 'registration-rules' ? ' is-closing' : ''}`} inert={authOpen || Boolean(contentLink)} aria-hidden={authOpen || Boolean(contentLink)}><ForumPage key={`registration-rule:${registrationRulePath}`} path={registrationRulePath} user={user ?? null} active={!authOpen && !contentLink} onBack={() => closeScreen('registration-rules')} onLogin={() => requestLogin(undefined, true)} onNavigate={openRegistrationRules} onDownload={downloadForumFile} /></div>}
        {authOpen && <div className={`oo-screen-enter oo-auth-screen${closingScreen === 'auth' ? ' is-closing' : ''}`}><AuthPanel onSuccess={finishLogin} onClose={() => closeScreen('auth')} /></div>}

        {filtersOpen && <SearchFilters sections={sections} value={searchFilters} query={query || searchInput} section={selectedSection} onClose={() => setFiltersOpen(false)} onApply={applySearch} />}
        {contentLink && <ContentLinkSheet url={contentLink} onClose={() => setContentLink(null)} />}
        {notification && <div className="oo-app-notification" role="status">{notification}</div>}
        {!overlayOpen && <ForumNavigation active={tab} hidden={navHidden} onNavigate={navigate} onCreate={() => requestLogin(forumRoutes.create)} />}
      </Page>
    </KonstaApp>
  );
}

function SectionIcon({ section }: { section: Section }) {
  const Icon = sectionIcons[section.id] || FileText;
  return <span className="oo-category-icon"><Icon size={24} strokeWidth={1.65} /></span>;
}





