import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from 'konsta/react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, Download, LoaderCircle, LogIn, RefreshCw, X } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { useUiText } from '../lib/ui-language';
import { FORUM_ORIGIN } from '../lib/native';
import { AppPageError, loadAppPage, loadAppPageCalendar, loadAppPageDiscussion, refreshAppPageCaptcha, submitAppPageForm, type AppPageData, type AppPageDiscussion, type AppPageField, type AppPageForm, type AppPageNode, type AppPageValues, type AppRun } from '../lib/app-page';
import './ForumPage.css';
import ZipUnlockDialog from './ZipUnlockDialog';
import ForumPageTools from './ForumPageTools';
import { submitZipUnlock, type ZipUnlockContext } from '../lib/coins';
import ForumTopicCard, { ForumAvatar, ForumTopicMetrics } from './ForumTopicCard';

export interface ForumPageProps { path: string; user: HomeData['user']; onBack: () => void; onLogin: () => void; onNavigate: (path: string) => void; onDownload: (path: string, fileName?: string) => void; active?: boolean }
interface Submit { formKey: string; buttonKey: string; values: AppPageValues; confirmation?: string }

function TabContent({ node, render }: { node: Extract<AppPageNode, { kind: 'tabs' }>; render: (nodes: AppPageNode[]) => ReactNode }) {
  const [selected, setSelected] = useState(0);
  return <div className="oo-forum-tabs"><div role="tablist">{node.tabs.map((tab, index) => <button type="button" key={`${index}-${tab.label}`} role="tab" aria-selected={selected === index} onClick={() => setSelected(index)}>{tab.label}</button>)}</div><div role="tabpanel">{render(node.tabs[selected]?.children || [])}</div></div>;
}

export default function ForumPage({ path, user, onBack, onLogin, onNavigate, onDownload, active = true }: ForumPageProps) {
  const { t } = useUiText();
  const identity = user?.profileUrl || '';
  const [pageIdentity, setPageIdentity] = useState(identity);
  const [page, setPage] = useState<AppPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeConfirmed, setNoticeConfirmed] = useState(false);
  const [details, setDetails] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, AppPageValues>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [confirmation, setConfirmation] = useState<Submit | null>(null);
  const [leave, setLeave] = useState<{ path?: string } | null>(null);
  const [zipDialog, setZipDialog] = useState<ZipUnlockContext | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipResults, setZipResults] = useState<Record<string, ZipUnlockContext>>({});
  const [remote, setRemote] = useState<Record<string, { loading?: boolean; data?: AppPageDiscussion; error?: string }>>({});
  const scroll = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLElement>(null);
  const action = useRef<AbortController | null>(null);
  const zipDownload = useRef<AbortController | null>(null);
  const remoteControllers = useRef(new Map<string, AbortController>());
  const inFlight = useRef(false);
  const generation = useRef(0);
  const draftOwner = useRef(identity);
  const latestIdentity = useRef(identity); latestIdentity.current = identity;
  const accountStateCurrent = !draftOwner.current || draftOwner.current === identity;
  const pageCurrent = pageIdentity === identity && (!identity || accountStateCurrent);
  const pendingSignIn = !identity && Boolean(draftOwner.current);
  const canProtectDraft = accountStateCurrent || pendingSignIn;
  const hasDraft = canProtectDraft && Object.keys(drafts).length > 0;
  const callbacks = useRef({ onBack, onLogin, onNavigate, onDownload }); callbacks.current = { onBack, onLogin, onNavigate, onDownload };

  useEffect(() => { setDrafts({}); setNotice(''); setDetails([]); setZipDialog(null); setZipResults({}); scroll.current?.scrollTo({ top: 0 }); }, [path]);
  useEffect(() => {
    if (!identity) return;
    if (draftOwner.current && draftOwner.current !== identity) {
      setDrafts({}); setConfirmation(null); setDetails([]); setNotice(''); setNoticeConfirmed(false); setLeave(null);
    }
    // Keep the last confirmed owner while the same account signs in again.
    draftOwner.current = identity;
  }, [identity]);
  useEffect(() => {
    const controller = new AbortController(), current = ++generation.current;
    action.current?.abort(); action.current = null; inFlight.current = false;
    zipDownload.current?.abort(); zipDownload.current = null;
    remoteControllers.current.forEach((request) => request.abort()); remoteControllers.current.clear();
    setPageIdentity(identity); setBusy(null); setZipBusy(false); setConfirmation(null); setLeave(null);
    setLoading(true); setPage(null); setError(''); setNeedsReload(false); setRemote({}); setZipDialog(null); setZipResults({});
    const valid = () => !controller.signal.aborted && generation.current === current && latestIdentity.current === identity;
    loadAppPage(path, controller.signal).then((next) => { if (valid()) setPage(next); }).catch((failure) => { if (valid()) setError(failure instanceof Error ? failure.message : '页面数据读取失败。'); }).finally(() => { if (valid()) setLoading(false); });
    return () => { controller.abort(); action.current?.abort(); zipDownload.current?.abort(); remoteControllers.current.forEach((request) => request.abort()); };
  }, [path, revision, identity]);

  useEffect(() => {
    if (!page) return;
    let anchor = new URL(path, FORUM_ORIGIN).hash.slice(1);
    try { anchor = decodeURIComponent(anchor); } catch { /* Use the literal fragment. */ }
    if (!anchor || ['app-checkin', 'home-feedback'].includes(anchor)) return;
    const frame = requestAnimationFrame(() => Array.from(scroll.current?.querySelectorAll<HTMLElement>('[data-page-anchor]') || []).find((element) => element.dataset.pageAnchor === anchor)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [page, path]);

  const goBack = () => {
    if (zipBusy) return;
    if (zipDialog) { setZipDialog(null); return; }
    if (busy) { setError('当前操作尚未确认，请等待返回结果。'); return; }
    if (confirmation) { setConfirmation(null); return; }
    if (hasDraft) setLeave({}); else callbacks.current.onBack();
  };
  useEffect(() => {
    const back = (event: Event) => {
      if (!active) return;
      if (screen.current?.closest('[inert],[aria-hidden="true"]')) return;
      if (!hasDraft && !confirmation && !busy && !leave) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      if (leave) setLeave(null); else goBack();
    };
    window.addEventListener('openorigin:back', back);
    return () => window.removeEventListener('openorigin:back', back);
  }, [hasDraft, confirmation, busy, leave, active]);
  useEffect(() => {
    const resume = () => { if (!inFlight.current && !hasDraft) setRevision((value) => value + 1); };
    window.addEventListener('openorigin:resume', resume);
    return () => window.removeEventListener('openorigin:resume', resume);
  }, [hasDraft]);

  function navigate(destination: string) {
    const url = new URL(destination, FORUM_ORIGIN);
    if (url.origin === FORUM_ORIGIN && url.pathname === '/login') { callbacks.current.onLogin(); return; }
    if (url.origin !== FORUM_ORIGIN) { callbacks.current.onNavigate(destination); return; }
    if (hasDraft) setLeave({ path: destination }); else callbacks.current.onNavigate(destination);
  }
  function update(form: AppPageForm, name: string, value: AppPageValues[string]) {
    if (!pageCurrent || !accountStateCurrent) return;
    const initial = Object.fromEntries(form.fields.map((field) => [field.name, field.initial]));
    setDrafts((previous) => {
      const next = { ...previous, [form.key]: { ...initial, ...previous[form.key], [name]: value } };
      if (JSON.stringify(next[form.key]) === JSON.stringify(initial)) delete next[form.key];
      return next;
    });
  }
  async function execute(request: Submit, confirmed = false) {
    if (!page || !pageCurrent || !accountStateCurrent || inFlight.current) return;
    const controller = new AbortController(), current = generation.current;
    action.current = controller; inFlight.current = true;
    setBusy(request.formKey); setError(''); setNotice(''); setNoticeConfirmed(false); setDetails([]); setConfirmation(null);
    try {
      const result = await submitAppPageForm(page, request.formKey, request.values, request.buttonKey, { confirmed, signal: controller.signal });
      if (controller.signal.aborted || generation.current !== current || latestIdentity.current !== identity) return;
      if (result.kind === 'navigate') { callbacks.current.onNavigate(result.location); return; }
      if (result.kind === 'authorize') {
        if (window.OpenOriginAndroid?.beginGithub) { window.OpenOriginAndroid.beginGithub(result.location); setNotice('授权已发起。完成后请刷新本页核对身份状态。'); }
        else setError('当前运行环境未提供系统授权回传，请在安卓 App 中重试该操作。');
        return;
      }
      if (result.kind === 'page') {
        setPage(result.page);
        if (result.error) setError(result.message); else { setNotice(result.message); setNoticeConfirmed(result.confirmed); }
        if (result.confirmed) setDrafts((previous) => { const next = { ...previous }; delete next[request.formKey]; return next; });
        return;
      }
      setDrafts((previous) => { const next = { ...previous }; delete next[request.formKey]; return next; });
      setNotice(result.message); setNoticeConfirmed(true); setDetails(result.details || []);
      if (result.location) { const url = new URL(result.location, FORUM_ORIGIN); if (url.pathname === '/login') callbacks.current.onLogin(); else if (url.pathname === '/attachment' && url.searchParams.get('dl') === '1') callbacks.current.onDownload(result.location); else callbacks.current.onNavigate(result.location); } else setRevision((value) => value + 1);
    } catch (failure) {
      if (controller.signal.aborted || generation.current !== current || latestIdentity.current !== identity) return;
      setError(failure instanceof Error ? failure.message : '结果尚未确认，请保留输入后核对。');
      if (failure instanceof AppPageError) { setNeedsReload(failure.requiresReload); if (failure.code === 'login_required') callbacks.current.onLogin(); }
    } finally { if (action.current === controller && generation.current === current) { inFlight.current = false; action.current = null; setBusy(null); } }
  }
  async function expand(key: string, calendar: boolean) {
    if (!page || !pageCurrent || remoteControllers.current.has(key)) return;
    const controller = new AbortController(), current = generation.current; remoteControllers.current.set(key, controller);
    setRemote((previous) => ({ ...previous, [key]: { loading: true } }));
    const valid = () => !controller.signal.aborted && generation.current === current && latestIdentity.current === identity;
    try { const data = await (calendar ? loadAppPageCalendar(page, key, controller.signal) : loadAppPageDiscussion(page, key, controller.signal)); if (valid()) setRemote((previous) => ({ ...previous, [key]: { data } })); }
    catch (failure) { if (valid()) setRemote((previous) => ({ ...previous, [key]: { error: failure instanceof Error ? failure.message : '内容暂未能读取。' } })); }
    finally { if (remoteControllers.current.get(key) === controller) remoteControllers.current.delete(key); }
  }
  async function downloadUnlocked(context: ZipUnlockContext) {
    if (!pageCurrent || !accountStateCurrent || zipDownload.current) return;
    const controller = new AbortController(), current = generation.current;
    zipDownload.current = controller; setZipBusy(true);
    try {
      const result = await submitZipUnlock(context, { confirmed: true, signal: controller.signal });
      if (!controller.signal.aborted && generation.current === current && latestIdentity.current === identity) callbacks.current.onDownload(result.downloadPath, context.fileName);
    } catch (failure) {
      if (!controller.signal.aborted && generation.current === current && latestIdentity.current === identity) setError(failure instanceof Error ? failure.message : '请刷新附件后重试。');
    } finally { if (zipDownload.current === controller && generation.current === current) { zipDownload.current = null; setZipBusy(false); } }
  }
  const formModels = new Map([...(page?.forms || []), ...Object.values(remote).flatMap((item) => item.data?.forms || [])].map((form) => [form.key, form]));

  function inline(items: AppRun[]): ReactNode {
    return items.map((run, index) => {
      const body = run.code ? <code>{run.text}</code> : run.strong ? <strong>{run.text}</strong> : run.text;
      return run.href ? <button type="button" className="oo-forum-inline-link" key={index} onClick={() => navigate(run.href!)}>{body}</button> : <span key={index}>{body}</span>;
    });
  }
  function fieldInput(form: AppPageForm, field: AppPageField): ReactNode {
    const data = drafts[form.key]?.[field.name] ?? field.initial;
    const shared = { name: field.name, required: field.required, disabled: Boolean(busy) || field.disabled, readOnly: field.readOnly, placeholder: field.placeholder, 'aria-label': field.label };
    if (field.type === 'textarea') return <textarea {...shared} rows={4} value={String(data)} minLength={field.minLength} maxLength={field.maxLength} onChange={(event) => update(form, field.name, event.target.value)} />;
    if (field.type === 'select') return <select {...shared} multiple={field.multiple} value={data as string | string[]} onChange={(event) => update(form, field.name, field.multiple ? Array.from(event.target.selectedOptions).map((option) => option.value) : event.target.value)}>{field.options?.map((option, index) => <option key={`${index}-${option.value}`} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select>;
    if (field.type === 'checkbox' || field.type === 'radio') return <input {...shared} type={field.type} checked={data === true} onChange={(event) => update(form, field.name, event.target.checked)} />;
    if (field.type === 'file') return <input {...shared} type="file" accept={field.accept} multiple={field.multiple} onChange={(event) => update(form, field.name, Array.from(event.target.files || []))} />;
    return <input {...shared} type={field.type} value={String(data)} minLength={field.minLength} maxLength={field.maxLength} min={field.min} max={field.max} step={field.step} pattern={field.pattern} autoComplete={field.type === 'password' ? 'current-password' : 'off'} onChange={(event) => update(form, field.name, event.target.value)} />;
  }
  function renderForm(key: string): ReactNode {
    if (!accountStateCurrent) return <div className="oo-forum-state"><p>{t("登录后继续填写。同一账号重新登录会保留未提交的输入。")}</p><Button rounded onClick={onLogin}>{t("登录账号")}</Button></div>;
    const form = formModels.get(key);
    if (!form) return <p className="oo-forum-unavailable">{t("表单上下文已变化，请刷新后重试。")}</p>;
    const submit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const button = form.buttons.find((item) => item.key === submitter?.dataset.submitKey) || form.buttons.find((item) => !item.disabled);
      if (!button || button.disabled) return;
      const values = Object.fromEntries(form.fields.filter((field) => !field.disabled).map((field) => [field.name, drafts[form.key]?.[field.name] ?? field.initial]));
      const request = { formKey: form.key, buttonKey: button.key, values, confirmation: button.confirmation };
      if (button.confirmation) setConfirmation(request); else void execute(request);
    };
    return <form className="oo-forum-form" onSubmit={submit} aria-label={form.title} aria-busy={busy === form.key}>
      {form.fields.length > 0 && <h3>{form.title}</h3>}
      {form.fields.map((field, index) => <label className={`oo-forum-field${['checkbox', 'radio'].includes(field.type) ? ' is-choice' : ''}`} key={`${field.name}-${index}`}><span>{field.label}{field.required && <small> *</small>}</span>{fieldInput(form, field)}{field.help && <small>{field.help}</small>}</label>)}
      {form.captcha && <button type="button" className="oo-forum-captcha" disabled={Boolean(busy)} aria-label={t("刷新验证码")} onClick={() => { try { setPage(refreshAppPageCaptcha(page!, form.key)); update(form, 'verify', ''); } catch (failure) { setError(failure instanceof Error ? failure.message : '验证码刷新失败。'); } }}><img src={form.captcha.src} alt={form.captcha.label} /><span><RefreshCw size={14} />{t("换一张验证码")}</span></button>}
      {form.reason && <p className="oo-forum-unavailable">{form.reason}</p>}
      <div className="oo-forum-form-actions">{form.buttons.map((button) => <div key={button.key}><Button rounded tonal type="submit" data-submit-key={button.key} disabled={Boolean(busy) || needsReload || button.disabled}>{busy === form.key && <LoaderCircle size={15} className="oo-spin" />}{button.label}</Button>{button.reason && button.reason !== form.reason && <small>{button.reason}</small>}</div>)}</div>
    </form>;
  }
  function render(nodes: AppPageNode[]): ReactNode {
    return nodes.map((node) => {
      if (node.kind === 'profile') return <section className="oo-forum-profile" key={node.key} aria-label={t("成员资料")}><header><ForumAvatar src={node.avatar} name={node.name} /><div><h2>{node.name}</h2>{node.level && <span className="oo-forum-level">{node.level}</span>}</div></header>{node.meta.length > 0 && <div className="oo-forum-profile-meta">{node.meta.map((field, index) => <span className="oo-forum-meta-field" key={index}>{index > 0 && <span className="oo-forum-meta-separator" aria-hidden="true">· </span>}{inline(field)}</span>)}</div>}{node.bio.length > 0 && <p className="oo-forum-profile-bio">{inline(node.bio)}</p>}{render(node.children)}</section>;
      if (node.kind === 'topic-card') return <ForumTopicCard key={node.key} topic={node.topic} onNavigate={navigate}>{render(node.children)}</ForumTopicCard>;
      if (node.kind === 'metric-list') return <div className="oo-forum-metric-list" key={node.key}><ForumTopicMetrics metrics={node.entries.map(entry => ({ ...entry.metric, content: render(entry.children) }))} />{render(node.children)}</div>;
      if (node.kind === 'reply-card') return <article className="oo-forum-profile-reply" key={node.key}><div>{node.badge && <span className="oo-forum-level">{node.badge}</span>}{node.time && <time title={node.timeDetail}>{node.time}</time>}</div><div className="oo-forum-reply-preview"><h3>{node.title}</h3><p>{node.excerpt}</p></div><div className="oo-forum-reply-actions"><button type="button" className="oo-forum-link" onClick={() => navigate(node.excerptHref || node.href)}><span>{t("查看回复")}</span><ArrowRight size={15} /></button>{node.excerptHref && node.excerptHref !== node.href && <button type="button" className="oo-forum-link" onClick={() => navigate(node.href)}><span>{t("查看主题")}</span><ArrowRight size={15} /></button>}</div>{render(node.children)}</article>;
      if (node.kind === 'navigation') return <nav className={`oo-forum-navigation is-${node.variant}`} key={node.key} aria-label={node.label}><div>{node.items.map((item, index) => {
        const label = item.direction ? item.label.replace(/^[‹«←]\s*/, '').replace(/\s*[›»→]$/, '') : item.label;
        const content = <>{item.direction === 'previous' && <ArrowLeft size={16} aria-hidden="true" />}{item.value !== undefined && <strong>{item.value}</strong>}<span>{t(label)}</span>{item.direction === 'next' && <ArrowRight size={16} aria-hidden="true" />}</>;
        const shared = { className: item.current ? 'is-current' : undefined, 'aria-current': item.current ? 'page' as const : undefined };
        return item.disabled ? <button type="button" key={index} disabled {...shared}>{content}</button> : item.href && !item.current ? <button type="button" key={index} {...shared} onClick={() => navigate(item.href!)}>{content}</button> : <span key={index} {...shared}>{content}</span>;
      })}</div>{render(node.children)}</nav>;
      if (node.kind === 'heading') return <h2 className={`oo-forum-heading level-${node.level || 2}`} key={node.key} data-page-anchor={node.anchor}>{inline(node.runs)}</h2>;
      if (node.kind === 'text') return <p className="oo-forum-text" key={node.key} data-page-anchor={node.anchor}>{inline(node.runs)}</p>;
      if (node.kind === 'image') return <img className={`oo-forum-image${node.small ? ' is-small' : ''}`} key={node.key} src={node.src} alt={node.alt} loading="lazy" referrerPolicy="no-referrer" />;
      if (node.kind === 'link') return <button type="button" className="oo-forum-link" key={node.key} onClick={() => node.download ? callbacks.current.onDownload(node.href, node.filename) : navigate(node.href)}><span>{node.label}</span>{node.download ? <Download size={17} /> : <ChevronRight size={16} />}</button>;
      if (node.kind === 'zip') { const context = zipResults[node.context.href] || node.context; return <button type="button" className="oo-forum-link" key={node.key} disabled={zipBusy} onClick={() => {
        if (!accountStateCurrent) callbacks.current.onLogin();
        else if (context.unlocked && context.cost === 0) void downloadUnlocked(context);
        else setZipDialog(context);
      }}><span>{node.label} · {context.cost > 0 ? `${context.cost} O币` : '免费下载'}</span><Download size={17} /></button>; }
      if (node.kind === 'group' || node.kind === 'list') return <section className={`oo-forum-${node.kind}`} key={node.key} data-page-anchor={node.anchor}>{render(node.children)}</section>;
      if (node.kind === 'details') return <details className="oo-forum-details" key={node.key} data-page-anchor={node.anchor}><summary>{node.label}<ChevronRight size={15} /></summary><div>{render(node.children)}</div></details>;
      if (node.kind === 'tabs') return <TabContent key={node.key} node={node} render={render} />;
      if (node.kind === 'table') return <div className="oo-forum-table" key={node.key}><table><tbody>{node.rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>;
      if (node.kind === 'form') return <div key={node.key}>{renderForm(node.formKey)}</div>;
      if (node.kind === 'discussion' || node.kind === 'calendar') {
        const key = node.kind === 'discussion' ? node.discussionKey : node.calendarKey, state = remote[key];
        return <section className="oo-forum-remote" key={node.key}><button type="button" disabled={state?.loading} onClick={() => void expand(key, node.kind === 'calendar')}>{state?.loading ? <LoaderCircle size={16} className="oo-spin" /> : <RefreshCw size={15} />}{state?.data ? `刷新${node.label}` : node.label}</button>{state?.error && <p role="alert">{state.error}</p>}{state?.data && render(state.data.nodes)}</section>;
      }
      if (node.kind === 'unavailable') return <div className="oo-forum-unavailable" key={node.key}><strong>{node.label}</strong><p>{node.reason}</p></div>;
      return null;
    });
  }

  return <section className="oo-forum-page" ref={screen} aria-label={pageCurrent && page?.title || '社区功能'}>
    <header className="oo-forum-toolbar"><button type="button" aria-label={t("返回")} onClick={goBack}><ArrowLeft size={23} /></button><strong>{pageCurrent && page?.title || '社区功能'}</strong><button type="button" aria-label={t("刷新页面数据")} disabled={loading || Boolean(busy)} onClick={() => setRevision((value) => value + 1)}><RefreshCw size={20} className={loading ? 'oo-spin' : ''} /></button><ForumPageTools path={path} title={pageCurrent && page?.title || '社区功能'} active={active} disabled={loading || !pageCurrent || Boolean(busy) || zipBusy} onTop={() => scroll.current?.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })} /></header>
    <div className="oo-forum-scroll" ref={scroll}>
      {pageCurrent && error && <div className="oo-forum-error" role="alert"><CircleAlert size={18} /><p>{error}</p><button type="button" disabled={Boolean(busy)} onClick={() => setRevision((value) => value + 1)}>{needsReload ? '刷新核对' : '重试'}</button></div>}
      {pageCurrent && accountStateCurrent && notice && <div className="oo-forum-notice" role="status">{noticeConfirmed ? <Check size={17} /> : <CircleAlert size={17} />}<p>{notice}</p></div>}
      {pageCurrent && accountStateCurrent && details.length > 0 && <section className="oo-forum-response"><h2>{t("服务器返回的结果")}</h2><p>{t("此内容仅在当前页面显示，请按需保存。")}</p><pre>{details.join('\n')}</pre></section>}
      {loading || !pageCurrent ? <div className="oo-forum-state" role="status"><LoaderCircle className="oo-spin" size={26} /><p>{t("正在读取社区数据…")}</p></div> : page?.status === 'login_required' ? <div className="oo-forum-state"><LogIn size={34} /><h2>{t("登录后继续")}</h2><p>{t("此功能需要使用社区账号。")}</p><Button rounded onClick={onLogin}>{t("登录账号")}<ArrowRight size={17} /></Button></div> : page?.status === 'ready' ? render(page.nodes) : <div className="oo-forum-state"><CircleAlert size={31} /><h2>{t("当前内容暂未能读取")}</h2><p>{page?.issues.join(' ') || '没有取得已识别的数据，请重新读取后再操作。'}</p><Button rounded tonal onClick={() => setRevision((value) => value + 1)}>{t("重新读取")}<RefreshCw size={16} /></Button></div>}
      {pageCurrent && page?.issues.map((issue, index) => <p className="oo-forum-unavailable" key={index}>{issue}</p>)}
    </div>
    <ZipUnlockDialog key={`${identity}:${generation.current}`} context={pageCurrent && accountStateCurrent ? zipDialog : null} active={active} onClose={() => setZipDialog(null)} onLogin={onLogin} onWallet={() => { setZipDialog(null); navigate('/account?view=wallet'); }} onReload={() => setRevision(value => value + 1)} onBusyChange={setZipBusy} onComplete={updated => setZipResults(previous => ({ ...previous, [updated.href]: updated }))} />
    {pageCurrent && accountStateCurrent && confirmation && <div className="oo-forum-dialog-backdrop"><section className="oo-forum-dialog" role="dialog" aria-modal="true" aria-label={t("确认操作")}><h2>{t("确认操作")}</h2><p>{confirmation.confirmation}</p><footer><Button rounded tonal onClick={() => setConfirmation(null)}>{t("取消")}</Button><Button rounded onClick={() => void execute(confirmation, true)}>{t("确认执行")}</Button></footer></section></div>}
    {pageCurrent && canProtectDraft && leave && <div className="oo-forum-dialog-backdrop"><section className="oo-forum-dialog" role="dialog" aria-modal="true" aria-label={t("离开未保存表单")}><h2>{t("还有未提交的内容")}</h2><p>{t("离开后，当前输入不会提交到社区。")}</p><footer><Button rounded tonal onClick={() => { setLeave(null); if (pendingSignIn) callbacks.current.onLogin(); }}>{pendingSignIn ? '继续登录' : '继续填写'}</Button><Button rounded onClick={() => { const destination = leave.path; setLeave(null); setDrafts({}); if (destination) callbacks.current.onNavigate(destination); else callbacks.current.onBack(); }}>{t("放弃输入并离开")}</Button></footer></section></div>}
  </section>;
}
