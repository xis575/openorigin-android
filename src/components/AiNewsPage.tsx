import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, ChevronsUp, ChevronsDown, CircleAlert, Eye, Languages, LoaderCircle, MessageCircle, Newspaper, RefreshCw, Search, Share2 } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { aiNewsJumpPath, aiNewsSearchPath, aiNewsTargetKey, AiNewsError, loadAiNews, type AiNewsData, type AiNewsItem } from '../lib/ai-news';
import { copyText, FORUM_ORIGIN, shareForumPage, showContentLink } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import './AiNewsPage.css';

export interface AiNewsPageProps {
  path: string; user?: HomeData['user']; onBack: () => void; onLogin: () => void; onNavigate: (path: string) => void;
  onDownload?: (path: string, name?: string) => void; active?: boolean;
}
function NewsCard({ item, onOpen }: { item: AiNewsItem; onOpen: (path: string) => void }) {
  const { t } = useUiText();
  const [failed, setFailed] = useState(false);
  return <article className="oo-ai-news-card"><button type="button" className="oo-ai-news-card-open" onClick={() => onOpen(item.href)} aria-label={`${t('阅读：')}${item.title}`}>
    {item.cover && !failed && <img src={item.cover} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}
    <div className="oo-ai-news-card-meta"><span>{t(item.category)}</span>{item.published && <time dateTime={item.datetime}>{item.published}</time>}</div>
    <h2>{item.title}</h2>{item.summary && <p>{item.summary}</p>}
    {item.tags.length > 0 && <div className="oo-ai-news-card-tags">{item.tags.map((tag, index) => <span key={`${index}-${tag}`}>#{tag}</span>)}</div>}
    <footer><span>{item.origin}</span><span>{item.views !== undefined && <span><Eye size={13} aria-hidden="true" />{t('浏览')} {item.views}</span>}{item.comments !== undefined && <span><MessageCircle size={13} aria-hidden="true" />{t('评论')} {item.comments}</span>}</span></footer>
    <span className="oo-ai-news-read">{t('阅读全文')}<ArrowRight size={14} aria-hidden="true" /></span>
  </button></article>;
}

export default function AiNewsPage({ path, user, active = true, onBack, onLogin, onNavigate }: AiNewsPageProps) {
  const { t } = useUiText();
  const owner = `${path}\0${user?.profileUrl || ''}`;
  const [result, setResult] = useState<{ owner: string; loading: boolean; data?: AiNewsData; error?: AiNewsError }>({ owner: '', loading: true });
  const [revision, setRevision] = useState(0), [query, setQuery] = useState(''), [original, setOriginal] = useState(false), [formError, setFormError] = useState('');
  const [folded, setFolded] = useState(false);
  const screen = useRef<HTMLElement>(null), scroll = useRef<HTMLDivElement>(null), navigationPending = useRef(false);
  const usable = () => active && !screen.current?.closest('[inert],[aria-hidden="true"]');
  const current = result.owner === owner, data = current ? result.data : undefined, error = current ? result.error : undefined, loading = !current || result.loading;
  useEffect(() => {
    navigationPending.current = false; setOriginal(false); setFolded(false); setFormError('');
    try { setQuery(new URL(path, FORUM_ORIGIN).searchParams.get('q') || ''); } catch { setQuery(''); }
    scroll.current?.scrollTo({ top: 0 });
  }, [owner, path]);
  useEffect(() => {
    const controller = new AbortController();
    setResult(previous => ({ owner, loading: true, data: previous.owner === owner ? previous.data : undefined }));
    loadAiNews(path, controller.signal).then(value => { if (!controller.signal.aborted) setResult({ owner, loading: false, data: value }); }).catch(failure => {
      if (controller.signal.aborted) return;
      const error = failure instanceof AiNewsError ? failure : new AiNewsError('新闻暂未能加载，请稍后重试。', 'network');
      // Retain a known page only during a temporary network error, never after access changes.
      setResult(previous => ({ owner, loading: false, error,
        data: error.code === 'network' && previous.owner === owner ? previous.data : undefined,
      }));
    });
    return () => controller.abort();
  }, [owner, path, revision]);
  useEffect(() => {
    const resume = () => { if (usable() && !loading) setRevision(value => value + 1); };
    window.addEventListener('openorigin:resume', resume);
    return () => window.removeEventListener('openorigin:resume', resume);
  }, [active, loading]);
  function go(destination: string) {
    if (!usable() || navigationPending.current) return;
    if (aiNewsTargetKey(destination) === aiNewsTargetKey(path)) return;
    navigationPending.current = true;
    try { onNavigate(destination); } catch { navigationPending.current = false; setFormError('页面暂未能打开，请重试。'); }
  }
  function search(event: FormEvent) {
    event.preventDefault(); if (!usable() || data?.kind !== 'archive') return;
    try { const target = aiNewsSearchPath(data, query); setFormError(''); if (target !== path) go(target); } catch (failure) { setFormError(failure instanceof Error ? failure.message : '搜索词无效。'); }
  }
  function jump(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!usable() || data?.kind !== 'archive' || !data.jump) return;
    const input = event.currentTarget.elements.namedItem(data.jump.field) as HTMLInputElement | null;
    try { const target = aiNewsJumpPath(data, input?.value || ''); setFormError(''); go(target); } catch (failure) { setFormError(failure instanceof Error ? failure.message : '页码无效。'); }
  }
  function richClick(event: MouseEvent<HTMLDivElement>) {
    if (!usable()) { event.preventDefault(); return; }
    const target = event.target instanceof Element ? event.target : null, copy = target?.closest('[data-reader-copy]');
    if (copy) { event.preventDefault(); void copyText(copy.parentElement?.querySelector('pre')?.textContent || ''); return; }
    const link = target?.closest('a[href]');
    if (!link) return;
    event.preventDefault(); const href = link.getAttribute('href')!;
    if (href.startsWith('#')) { Array.from(scroll.current?.querySelectorAll('[id]') || []).find(node => node.id === href.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const url = new URL(href, FORUM_ORIGIN);
    if (url.origin === FORUM_ORIGIN && url.pathname === '/login') onLogin(); else showContentLink(url.href);
  }
  const article = data?.kind === 'article' ? data : undefined;
  const content = article && original && article.original ? article.original : article;
  return <section className="oo-ai-news-page" ref={screen} aria-label={t('AI 新闻')}>
    <header className="oo-ai-news-toolbar">
      <button type="button" aria-label={t('返回')} onClick={() => { if (usable()) onBack(); }}><ArrowLeft size={23} /></button>
      <h1>{t('AI 新闻')}</h1>
      {(!error || error.code === 'login_required') && <button type="button" aria-label={t('刷新新闻')} disabled={loading || !active} onClick={() => { if (usable()) setRevision(value => value + 1); }}><RefreshCw size={20} className={loading ? 'oo-spin' : ''} /></button>}
    </header>
    {data && error && <div className="oo-error" role="alert">
      <CircleAlert size={18} /><span>{error.message}</span>
      <button type="button" onClick={() => { if (usable()) setRevision(value => value + 1); }}>{t('重新读取')}</button>
    </div>}
    <div className="oo-ai-news-scroll" ref={scroll} aria-busy={loading}>
      {!data && loading ? <div className="oo-ai-news-state" role="status"><LoaderCircle size={30} className="oo-spin" /><h2>{t('正在读取新闻')}</h2></div> : !data && error ? <div className="oo-ai-news-state" role="alert"><CircleAlert size={32} /><h2>{t('新闻暂未能加载')}</h2><p>{error.message}</p><button type="button" onClick={() => { if (!usable()) return; if (error.code === 'login_required') onLogin(); else setRevision(value => value + 1); }}>{t(error.code === 'login_required' ? '登录社区账号' : '重新读取')}</button></div> : data?.kind === 'archive' ? <>
        <div className="oo-ai-news-heading"><Newspaper size={25} aria-hidden="true" /><div><h2>{data.title}</h2>{data.summary && <p>{data.summary}</p>}</div></div>
        <nav className="oo-ai-news-categories" aria-label={t('新闻分类')}>{data.categories.map((category, index) => category.current ? <span aria-current="page" key={index}>{t(category.label)}{category.count && <small>{category.count}</small>}</span> : <button type="button" key={index} onClick={() => category.href && go(category.href)}>{t(category.label)}{category.count && <small>{category.count}</small>}</button>)}</nav>
        <form className="oo-ai-news-search" onSubmit={search}><label><Search size={18} aria-hidden="true" /><input type="search" aria-label={t('搜索 AI 新闻')} placeholder={t('搜索历史新闻')} maxLength={data.search.maxLength} value={query} onChange={event => setQuery(event.target.value)} /></label><button type="submit">{t('搜索')}</button></form>
        {formError && <p className="oo-ai-news-error" role="alert">{formError}</p>}
        {data.items.length ? <div className="oo-ai-news-list">{data.items.map(item => <NewsCard key={item.id} item={item} onOpen={go} />)}</div> : <div className="oo-ai-news-state"><Search size={30} /><h2>{t('没有找到相关新闻')}</h2><p>{t('换个关键词，或选择其他分类。')}</p>{data.search.query && <button type="button" onClick={() => { setQuery(''); go(aiNewsSearchPath(data, '')); }}>{t('清除关键词')}</button>}</div>}
        {data.pagination.length > 0 && <nav className="oo-ai-news-pagination" aria-label={t('新闻分页')}>{data.pagination.map((item, index) => item.current ? <span aria-current="page" key={index}>{t(item.label)}</span> : item.href && !item.disabled ? <button type="button" key={index} onClick={() => go(item.href!)}>{item.direction === 'previous' && <ArrowLeft size={15} />}{t(item.label)}{item.direction === 'next' && <ArrowRight size={15} />}</button> : <button type="button" disabled key={index}>{t(item.label)}</button>)}</nav>}
        {data.jump && <form className="oo-ai-news-jump" aria-label={t('新闻跳页')} action={data.jump.action} method="get" onSubmit={jump}><label>{t('跳至页码')}<input name={data.jump.field} aria-label={t('跳至页码')} type="number" inputMode="numeric" min={data.jump.min} max={data.jump.max} defaultValue={data.jump.value} required /></label><button type="submit">{t(data.jump.label)}</button></form>}
      </> : article && content && <article className="oo-ai-news-article"><header><span className="oo-ai-news-article-category">{article.category}</span><h2>{content.title}</h2><p className="oo-ai-news-article-meta">{article.metadata}</p>{content.summary && <p className="oo-ai-news-article-summary">{content.summary}</p>}</header>
        {(article.translationNotice || article.original) && <div className="oo-ai-news-language"><span><Languages size={16} aria-hidden="true" />{original ? t('原文') : article.translationNotice || t('译文')}</span>{article.original && <button type="button" aria-pressed={original} onClick={() => { if (usable()) { setOriginal(value => !value); setFolded(false); } }}>{t(original ? '查看译文' : '查看原文')}</button>}</div>}
        <button type="button" className="oo-news-fold" aria-expanded={!folded} aria-controls="oo-news-content" onClick={() => { if (usable()) setFolded(!folded); }}>
          {folded ? <ChevronsDown size={17} /> : <ChevronsUp size={17} />}{t(folded ? '展开正文' : '收起正文')}
        </button>
        <div hidden={folded} id="oo-news-content" className="oo-reader-body oo-ai-news-body" onClick={richClick} dangerouslySetInnerHTML={{ __html: content.html }} />
        {article.tags.length > 0 && <nav className="oo-ai-news-tags" aria-label={t('资讯标签')}>{article.tags.map((tag, index) => <button type="button" key={index} onClick={() => tag.href && go(tag.href)}>{tag.label}</button>)}</nav>}
        {article.commentsNotice && <div className="oo-ai-news-comments-notice"><p>{article.commentsNotice}</p><button type="button" onClick={() => { if (usable()) onLogin(); }}>{t('登录后参与讨论')}</button></div>}
        {formError && <p className="oo-ai-news-error" role="alert">{formError}</p>}
        <footer className="oo-ai-news-article-actions">{article.discussionPath && <button type="button" onClick={() => go(article.discussionPath!)}><BookOpen size={18} aria-hidden="true" />{t('讨论与互动')}</button>}<button type="button" onClick={() => { if (usable()) shareForumPage(article.title, article.sourcePath); }}><Share2 size={18} aria-hidden="true" />{t('分享资讯')}</button></footer>
      </article>}
    </div>
  </section>;
}
