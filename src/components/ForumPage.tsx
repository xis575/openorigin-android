import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from 'konsta/react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, Download, LoaderCircle, LogIn, Medal, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { useUiText } from '../lib/ui-language';
import { CalendarGrid, CalendarPanel, CheckinCard } from './CheckinCards';
import { FilePicker, MemberId } from './AccountControls';
import ChoiceGroup from './ChoiceGroup';
import { FeedbackCard, GuideSection } from './CommunityCards';
import FootprintSearch from './FootprintSearch';
import FootprintCard, { footprintPrompt } from './FootprintCard';
import { FootprintError, submitFootprintAction, type FootprintAction } from '../lib/footprints';
import { GrowthTimeline, NotificationCard } from './ActivityCards';
import { useNoticeRead } from './NoticeRead';
import ForumHub, { ShortcutIcon } from './ForumHub';
import { usePullRefresh } from './PullRefresh';
import { copyText, FORUM_ORIGIN, notify } from '../lib/native';
import { AppPageError, appPageNoticeInbox, loadAppPage, loadAppPageCalendar, loadAppPageDiscussion, refreshAppPageCaptcha, submitAppPageForm, type AppPageData, type AppPageDiscussion, type AppPageField, type AppPageForm, type AppPageNode, type AppPageValues, type AppRun } from '../lib/app-page';
import './ForumPage.css';
import type { AccountIdentity } from '../lib/setup-ui';
import { IdentityCard, PasswordInput, ProfileText, SecurityRow, PreferenceSwitch } from './SettingsPanels';
import { ExtraPageControls } from './ExtraPageControls';
import MemberRow from './MemberRow';
import Wardrobe from './Wardrobe';
import { EventEntry, EventOverview, RankEntry, RankTabs } from './CompetitionCards';
import ZipUnlockDialog from './ZipUnlockDialog';
import ForumPageTools from './ForumPageTools';
import ForumPageDiscussion from './ForumPageDiscussion';
import { submitZipUnlock, type ZipUnlockContext } from '../lib/coins';
import ForumTopicCard, { ForumAvatar, ForumTopicMetrics } from './ForumTopicCard';

export interface ForumPageProps { path: string; user: HomeData['user']; onBack: () => void; onLogin: () => void; onNavigate: (path: string) => void; onSelectSection?: (path: string) => void; onDownload: (path: string, fileName?: string) => void; active?: boolean }
type PendingAction = Submit | { footprint: FootprintAction; confirmation: string };
interface Submit { formKey: string; buttonKey: string; values: AppPageValues; confirmation?: string }

export default function ForumPage({ path, user, onBack, onLogin, onNavigate, onSelectSection = onNavigate, onDownload, active = true }: ForumPageProps) {
  const { t } = useUiText();
  const identity = user?.profileUrl || '';
  const [pageIdentity, setPageIdentity] = useState(identity);
  const [page, setPage] = useState<AppPageData | null>(null);
  const [loadedPath, setLoadedPath] = useState(path);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeConfirmed, setNoticeConfirmed] = useState(false);
  const [details, setDetails] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, AppPageValues>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [confirmation, setConfirmation] = useState<PendingAction | null>(null);
  const [leave, setLeave] = useState<{ path?: string; section?: boolean } | null>(null);
  const [zipDialog, setZipDialog] = useState<ZipUnlockContext | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipResults, setZipResults] = useState<Record<string, ZipUnlockContext>>({});
  const [remote, setRemote] = useState<Record<string, { loading?: boolean; data?: AppPageDiscussion; error?: string; requested?: string }>>({});
  const scroll = useRef<HTMLDivElement>(null);
  const keepSortPosition = useRef('');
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
  const switching = loadedPath !== path;
  const blocked = loading || switching || !pageCurrent;
  const showingPrevious = switching && page?.status === 'ready' && pageCurrent;
  const noticePages = useMemo(() => {
    const inbox = pageCurrent && page?.status === 'ready' && appPageNoticeInbox(page);
    return inbox ? [inbox] : [];
  }, [page, pageCurrent]);
  const readingNotices = active && !blocked && !!identity && accountStateCurrent && !busy && !needsReload &&
    !confirmation && !leave && !zipDialog && !zipBusy && Boolean(noticePages[0]?.readToken);
  const reads = useNoticeRead(scroll, readingNotices, noticePages, identity);
  const pull = usePullRefresh({
    enabled: active && !loading && !busy && !zipBusy && !confirmation && !leave && !zipDialog,
    refreshing: loading && Boolean(page) && pageCurrent,
    onRefresh: () => setRevision(value => value + 1),
  });
  const callbacks = useRef({ onBack, onLogin, onNavigate, onSelectSection, onDownload });
  callbacks.current = { onBack, onLogin, onNavigate, onSelectSection, onDownload };

  useEffect(() => {
    setDrafts({}); setNotice(''); setDetails([]); setZipDialog(null); setZipResults({});
    // Reordering the same event should not send the reader back above the podium.
    if (keepSortPosition.current !== path) scroll.current?.scrollTo({ top: 0 });
    keepSortPosition.current = '';
  }, [path]);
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
    setLoading(true); setError(''); setZipDialog(null);
    if (pageIdentity !== identity || switching) {
      if (pageIdentity !== identity) setPage(null);
      setRemote({}); setZipResults({});
    } else {
      // An interrupted month/discussion request must be retryable if the page refresh also fails.
      setRemote(previous => Object.fromEntries(Object.entries(previous).map(([key, state]) =>
        [key, state.loading ? { ...state, loading: false, error: '加载中断，请重试。' } : state])));
    }
    const valid = () => !controller.signal.aborted && generation.current === current && latestIdentity.current === identity;
    loadAppPage(path, controller.signal).then(next => {
      if (!valid()) return;
      setPage(next);
      setLoadedPath(path);
      setNeedsReload(false);
      setRemote({});
      setZipResults({});
    }).catch(failure => {
      if (!valid()) return;
      if (failure instanceof AppPageError && failure.code !== 'network') setPage(null);
      setError(failure instanceof Error ? failure.message : '页面数据读取失败。');
    }).finally(() => { if (valid()) setLoading(false); });
    return () => { controller.abort(); action.current?.abort(); zipDownload.current?.abort(); remoteControllers.current.forEach((request) => request.abort()); };
  }, [path, revision, identity]);

  useEffect(() => {
    if (!page || switching) return;
    let anchor = new URL(path, FORUM_ORIGIN).hash.slice(1);
    try { anchor = decodeURIComponent(anchor); } catch { /* Use the literal fragment. */ }
    if (!anchor || ['app-checkin', 'home-feedback'].includes(anchor)) return;
    const frame = requestAnimationFrame(() => Array.from(scroll.current?.querySelectorAll<HTMLElement>('[data-page-anchor]') || []).find((element) => element.dataset.pageAnchor === anchor)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [Boolean(page), path, switching]);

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
    const resume = () => {
      // The Android photo picker can resume the WebView before delivering the file.
      const picker = screen.current?.querySelector<HTMLInputElement>('.oo-id-input[data-picking]');
      if (picker) { delete picker.dataset.picking; return; }
      if (document.querySelector('.oo-avatar-studio')) return;
      if (active && !loading && !inFlight.current && !hasDraft && !zipBusy && !zipDialog && !confirmation && !leave) setRevision(value => value + 1);
    };
    window.addEventListener('openorigin:resume', resume);
    return () => window.removeEventListener('openorigin:resume', resume);
  }, [active, loading, hasDraft, zipBusy, zipDialog, confirmation, leave]);

  function follow(destination: string, section = false) {
    if (section) callbacks.current.onSelectSection(destination);
    else callbacks.current.onNavigate(destination);
  }

  function navigate(destination: string, section = false) {
    const url = new URL(destination, FORUM_ORIGIN);
    if (url.origin === FORUM_ORIGIN && url.pathname === '/login') { callbacks.current.onLogin(); return; }
    if (url.origin !== FORUM_ORIGIN) { callbacks.current.onNavigate(destination); return; }
    const here = new URL(path, FORUM_ORIGIN);
    if (url.pathname === here.pathname && url.search === here.search && url.hash) {
      let anchor = url.hash.slice(1);
      try { anchor = decodeURIComponent(anchor); } catch { /* Use the literal fragment. */ }
      const section = Array.from(scroll.current?.querySelectorAll<HTMLElement>('[data-page-anchor]') ?? []).find(el => el.dataset.pageAnchor === anchor);
      if (section) { section.scrollIntoView({ block: 'start' }); return; }
    }
    if (hasDraft) setLeave({ path: destination, section }); else follow(destination, section);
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
  async function execute(request: PendingAction, confirmed = false) {
    if (!page || blocked || needsReload || !accountStateCurrent || inFlight.current) return;
    const controller = new AbortController(), current = generation.current;
    action.current = controller; inFlight.current = true;
    setBusy('footprint' in request ? 'footprint' : request.formKey); setError(''); setNotice(''); setNoticeConfirmed(false); setDetails([]); setConfirmation(null);
    try {
      if ('footprint' in request) {
        const result = await submitFootprintAction(request.footprint, { confirmed, signal: controller.signal });
        if (controller.signal.aborted || generation.current !== current || latestIdentity.current !== identity) return;
        if (request.footprint.kind === 'remove' && (scroll.current?.scrollTop || 0) > 60) notify(result.message);
        else { setNotice(result.message); setNoticeConfirmed(true); }
        setNeedsReload(true);
        setRevision(value => value + 1);
        return;
      }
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
      if (result.location && page.nodes.some(node => node.kind === 'wardrobe') && new URL(result.location, FORUM_ORIGIN).pathname === '/wardrobe') {
        if (result.location === path) setRevision(value => value + 1);
        else callbacks.current.onSelectSection(result.location);
        return;
      }
      if (result.location) { const url = new URL(result.location, FORUM_ORIGIN); if (url.pathname === '/login') callbacks.current.onLogin(); else if (url.pathname === '/attachment' && url.searchParams.get('dl') === '1') callbacks.current.onDownload(result.location); else callbacks.current.onNavigate(result.location); } else setRevision((value) => value + 1);
    } catch (failure) {
      if (controller.signal.aborted || generation.current !== current || latestIdentity.current !== identity) return;
      setError(failure instanceof Error ? failure.message : '结果尚未确认，请保留输入后核对。');
      if (failure instanceof FootprintError) {
        setNeedsReload(failure.requiresReload);
        if (failure.loginRequired) callbacks.current.onLogin();
        scroll.current?.scrollTo({ top: 0, behavior: 'instant' });
      }
      if (page.nodes.some(node => node.kind === 'wardrobe')) scroll.current?.scrollTo({ top: 0, behavior: 'instant' });
      if (failure instanceof AppPageError) { setNeedsReload(failure.requiresReload); if (failure.code === 'login_required') callbacks.current.onLogin(); }
    } finally { if (action.current === controller && generation.current === current) { inFlight.current = false; action.current = null; setBusy(null); } }
  }
  async function expand(key: string, calendar: boolean) {
    // All month buttons target the same panel. Never nest a month inside the
    // preceding one: a previous → next round trip otherwise renders recursively.
    const slot = calendar ? 'calendar' : key;
    if (!page || blocked || busy || remoteControllers.current.has(slot)) return;
    const controller = new AbortController(), current = generation.current;
    remoteControllers.current.set(slot, controller);
    setRemote(previous => ({ ...previous, [slot]: { loading: true, data: previous[slot]?.data, requested: key } }));
    const valid = () => !controller.signal.aborted && generation.current === current && latestIdentity.current === identity;
    try {
      const data = await (calendar ? loadAppPageCalendar(page, key, controller.signal) : loadAppPageDiscussion(page, key, controller.signal));
      if (valid()) setRemote(previous => ({ ...previous, [slot]: { data } }));
    } catch (failure) {
      if (!valid()) return;
      setRemote(previous => ({ ...previous, [slot]: { data: previous[slot]?.data, requested: key, error: failure instanceof Error ? failure.message : '内容暂未能读取。' } }));
      if (failure instanceof AppPageError && failure.code === 'login_required') callbacks.current.onLogin();
    } finally {
      if (remoteControllers.current.get(slot) === controller) remoteControllers.current.delete(slot);
    }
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
    const shared = { name: field.name, required: field.required, disabled: blocked || Boolean(busy) || field.disabled, readOnly: field.readOnly, placeholder: field.placeholder, 'aria-label': field.label };
    if (field.type === 'password') return <PasswordInput {...shared} value={String(data)} minLength={field.minLength}
      maxLength={field.maxLength} pattern={field.pattern} autoComplete={settings && ['password', 'rpassword'].includes(field.name) ? 'new-password' : 'current-password'}
      onChange={event => update(form, field.name, event.target.value)} />;
    if (field.type === 'textarea') return <textarea {...shared} rows={4} value={String(data)} minLength={field.minLength} maxLength={field.maxLength} onChange={(event) => update(form, field.name, event.target.value)} />;
    if (field.type === 'select') return <select {...shared} multiple={field.multiple} value={data as string | string[]} onChange={(event) => update(form, field.name, field.multiple ? Array.from(event.target.selectedOptions).map((option) => option.value) : event.target.value)}>{field.options?.map((option, index) => <option key={`${index}-${option.value}`} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select>;
    if (field.type === 'checkbox' || field.type === 'radio') return <input {...shared} type={field.type} checked={data === true} onChange={(event) => update(form, field.name, event.target.checked)} />;
    return <input {...shared} type={field.type} value={String(data)} minLength={field.minLength} maxLength={field.maxLength} min={field.min} max={field.max} step={field.step} pattern={field.pattern} autoComplete="off" onChange={(event) => update(form, field.name, event.target.value)} />;
  }
  function renderForm(key: string, member?: AccountIdentity): ReactNode {
    if (!accountStateCurrent) return <div className="oo-forum-state"><p>{t("登录后继续填写。同一账号重新登录会保留未提交的输入。")}</p><Button rounded onClick={onLogin}>{t("登录账号")}</Button></div>;
    const form = formModels.get(key);
    if (!form) return <p className="oo-forum-unavailable">{t("表单上下文已变化，请刷新后重试。")}</p>;
    const submit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const button = form.buttons.find((item) => item.key === submitter?.dataset.submitKey) || form.buttons.find((item) => !item.disabled);
      if (blocked || needsReload || !button || button.disabled) return;
      const values = Object.fromEntries(form.fields.filter((field) => !field.disabled).map((field) => [field.name, drafts[form.key]?.[field.name] ?? field.initial]));
      const request = { formKey: form.key, buttonKey: button.key, values, confirmation: button.confirmation };
      if (button.confirmation) setConfirmation(request); else void execute(request);
    };
    if (member && form.fields.length === 1 && form.fields[0].type === 'file') {
      const field = form.fields[0], button = form.buttons[0];
      const value = drafts[form.key]?.[field.name];
      const file = Array.isArray(value) && value[0] instanceof File ? value[0] : undefined;
      const disabled = blocked || Boolean(busy) || needsReload || !button || button.disabled;
      return <form className="oo-id-form" onSubmit={submit} aria-label={form.title} aria-busy={busy === form.key}>
        <IdentityCard identity={member} field={field} file={file} disabled={disabled} navigate={navigate}
          onFile={selected => update(form, field.name, selected ? [selected] : field.initial)} />
        {(form.reason || button?.reason) && <p className="oo-forum-unavailable">{form.reason || button.reason}</p>}
        {file && button && <button className="oo-avatar-submit" type="submit" disabled={disabled} data-submit-key={button.key}>
          {busy === form.key ? <LoaderCircle size={17} className="oo-spin" /> : <Check size={17} />}{t('上传头像')}</button>}
      </form>;
    }
    const profile = settings && form.fields.some(field => ['nickname', 'jiesao'].includes(field.name));
    const prefs = page?.sourcePath.startsWith('/account?') && new URL(page.sourcePath, FORUM_ORIGIN).searchParams.get('view') === 'preferences';
    return <form className={'oo-forum-form' + (profile ? ' is-profile-edit' : prefs ? ' is-pref-edit' : '')} onSubmit={submit} aria-label={form.title} aria-busy={busy === form.key}>
      {profile ? <h3>{t('个人资料')}</h3> : form.fields.length > 0 && !(form.buttons.length === 1 && form.buttons[0].label === form.title) && <h3>{form.title}</h3>}
      {form.fields.map((field, index) => {
        if (field.type === 'file') return <FilePicker key={field.name} field={field}
          value={drafts[form.key]?.[field.name] ?? field.initial} disabled={blocked || !!busy || field.disabled || field.readOnly}
          onChange={value => update(form, field.name, value)} />;
        const options = field.options;
        const value = String(drafts[form.key]?.[field.name] ?? field.initial);
        const disabled = blocked || Boolean(busy) || field.disabled || field.readOnly;
        if (profile && ['nickname', 'jiesao'].includes(field.name) && ['text', 'textarea'].includes(field.type)) {
          return <ProfileText key={field.name} field={field} value={value} disabled={disabled}
            onChange={next => update(form, field.name, next)} />;
        }
        if (prefs && field.type === 'select' && !field.multiple && options?.length === 2 &&
            options.some(o => o.label === '接收') && options.some(o => o.label === '不接收') &&
            options[0].value !== options[1].value && options.some(o => o.value === value)) {
          return <PreferenceSwitch key={field.name} field={field} value={value} disabled={disabled}
            onChange={next => update(form, field.name, next)} />;
        }
        if (field.type === 'select' && !field.multiple && options && options.length > 1 && options.length <= 5 &&
            options.every(option => option.label && option.label.length <= 20) && new Set(options.map(option => option.value)).size === options.length) {
          return <ChoiceGroup key={field.name} name={field.name} label={field.label} options={options} hint={field.help}
            disabled={blocked || Boolean(busy) || field.disabled || field.readOnly} required={field.required}
            value={String(drafts[form.key]?.[field.name] ?? field.initial)} onChange={value => update(form, field.name, value)} />;
        }
        const Field = field.type === 'password' ? 'div' : 'label';
        return <Field className={`oo-forum-field${['checkbox', 'radio'].includes(field.type) ? ' is-choice' : ''}`} key={`${field.name}-${index}`}><span>{field.label}{field.required && <small> *</small>}</span>{fieldInput(form, field)}{field.help && <small>{field.help}</small>}</Field>;
      })}
      {form.captcha && <button type="button" className="oo-forum-captcha" disabled={blocked || Boolean(busy)} aria-label={t("刷新验证码")} onClick={() => { try { setPage(refreshAppPageCaptcha(page!, form.key)); update(form, 'verify', ''); } catch (failure) { setError(failure instanceof Error ? failure.message : '验证码刷新失败。'); } }}><img src={form.captcha.src} alt={form.captcha.label} /><span><RefreshCw size={14} />{t("换一张验证码")}</span></button>}
      {form.reason && <p className="oo-forum-unavailable">{form.reason}</p>}
      <div className="oo-forum-form-actions">{form.buttons.map((button) => <div key={button.key}><Button rounded tonal type="submit" data-submit-key={button.key} disabled={blocked || Boolean(busy) || needsReload || button.disabled}>{busy === form.key && <LoaderCircle size={15} className="oo-spin" />}{button.label}</Button>{button.reason && button.reason !== form.reason && <small>{button.reason}</small>}</div>)}</div>
    </form>;
  }
  function render(nodes: AppPageNode[], filtered = false): ReactNode {
    if (!filtered && nodes === page?.nodes && page.title === '我的足迹') {
      return <FootprintSearch key={JSON.stringify([identity, page.sourcePath])} nodes={nodes} render={visible => render(visible, true)} />;
    }
    return nodes.map((node, index) => {
      // Move the adjacent profile link into the account grid, preserving its original destination.
      const next = nodes[index + 1];
      // The fixed toolbar owns the settings back action, including draft protection.
      if (node.kind === 'back') return null;
      if (node.kind === 'feedback-card') return <FeedbackCard key={node.key} data={node} open={navigate}>{render(node.children)}</FeedbackCard>;
      if (node.kind === 'guide-section') return <GuideSection key={node.key} data={node} path={path}>{render(node.children)}</GuideSection>;
      if (node.kind === 'extra-control') return <ExtraPageControls key={node.key} control={node.control} open={navigate} />;
      if (node.kind === 'identity-card') return accountStateCurrent ? <div key={identity + node.key} className="oo-profile-top" data-page-anchor={node.anchor}>
        {node.identity.uploadKey ? renderForm(node.identity.uploadKey, node.identity)
          : <IdentityCard identity={node.identity} disabled={blocked} navigate={navigate} />}</div> : null;
      if (node.kind === 'security-row') return accountStateCurrent ? <SecurityRow key={identity + node.key} item={node.item} anchor={node.anchor}>
        {node.children.length ? render(node.children) : null}</SecurityRow> : null;
      if (node.kind === 'member-id') return accountStateCurrent ? <MemberId key={node.key} member={node} /> : null;
      if (node.kind === 'link' && node.label === '返回个人主页' && !node.external && !node.download && next?.kind === 'navigation' && next.variant === 'account') return null;
      if (node.kind === 'footprint-action' || node.kind === 'footprint-entry') return <FootprintCard key={node.key} node={node}
        blocked={!active || blocked || !!busy || needsReload || !accountStateCurrent} open={navigate}
        confirm={(footprint, title) => setConfirmation({ footprint, confirmation: footprintPrompt(footprint, title) })} />;
      if (node.kind === 'member-row') return <MemberRow key={node.key} member={node} open={navigate}>{render(node.children)}</MemberRow>;
      if (node.kind === 'profile') return <section className="oo-forum-profile" key={node.key} aria-label={t("成员资料")}><header><ForumAvatar src={node.avatar} name={node.name} /><div><h2>{node.name}</h2>{node.level && <span className="oo-forum-level">{node.level}</span>}</div></header>{node.meta.length > 0 && <div className="oo-forum-profile-meta">{node.meta.map((field, index) => <span className="oo-forum-meta-field" key={index}>{index > 0 && <span className="oo-forum-meta-separator" aria-hidden="true">· </span>}{inline(field)}</span>)}</div>}{node.bio.length > 0 && <p className="oo-forum-profile-bio">{inline(node.bio)}</p>}{render(node.children)}</section>;
      if (node.kind === 'topic-card') return <ForumTopicCard key={node.key} topic={node.topic} onNavigate={navigate}>{render(node.children)}</ForumTopicCard>;
      if (node.kind === 'metric-list') return <div className="oo-forum-metric-list" key={node.key}><ForumTopicMetrics metrics={node.entries.map(entry => ({ ...entry.metric, content: render(entry.children) }))} />{render(node.children)}</div>;
      if (node.kind === 'reply-card') return <article className="oo-forum-profile-reply" key={node.key}><div>{node.badge && <span className="oo-forum-level">{node.badge}</span>}{node.time && <time title={node.timeDetail}>{node.time}</time>}</div><div className="oo-forum-reply-preview"><h3>{node.title}</h3><p>{node.excerpt}</p></div><div className="oo-forum-reply-actions"><button type="button" className="oo-forum-link" onClick={() => navigate(node.excerptHref || node.href)}><span>{t("查看回复")}</span><ArrowRight size={15} /></button>{node.excerptHref && node.excerptHref !== node.href && <button type="button" className="oo-forum-link" onClick={() => navigate(node.href)}><span>{t("查看主题")}</span><ArrowRight size={15} /></button>}</div>{render(node.children)}</article>;
      if (node.kind === 'navigation' && (node.variant === 'account' || node.variant === 'notice' || node.variant === 'filters')) {
        const previous = nodes[index - 1];
        const items = node.variant === 'account' && previous?.kind === 'link' && previous.label === '返回个人主页' && !previous.external && !previous.download
          ? [...node.items, { label: previous.label, href: previous.href }] : node.items;
        return <ForumHub key={node.key} variant={node.variant} label={node.label} items={items} path={path} onNavigate={href => navigate(href, true)} />;
      }
      if (node.kind === 'navigation') return <nav className={`oo-forum-navigation is-${node.variant}`} key={node.key} aria-label={node.label}><div>{node.items.map((item, index) => {
        const label = item.direction ? item.label.replace(/^[‹«←]\s*/, '').replace(/\s*[›»→]$/, '') : item.label;
        const content = <>{item.direction === 'previous' && <ArrowLeft size={16} aria-hidden="true" />}{item.value !== undefined && <strong>{item.value}</strong>}<span>{t(label)}</span>{item.direction === 'next' && <ArrowRight size={16} aria-hidden="true" />}</>;
        const shared = { className: item.current ? 'is-current' : undefined, 'aria-current': item.current ? 'page' as const : undefined };
        return item.disabled ? <button type="button" key={index} disabled {...shared}>{content}</button> : item.href && !item.current ? <button type="button" key={index} {...shared} onClick={() => {
          if (node.variant === 'event-sorts' && !hasDraft) keepSortPosition.current = item.href!;
          navigate(item.href!, true);
        }}>{content}</button> : <span key={index} {...shared}>{content}</span>;
      })}</div>{render(node.children)}</nav>;
      if (node.kind === 'heading') return <h2 className={`oo-forum-heading level-${node.level || 2}`} key={node.key} data-page-anchor={node.anchor}>{inline(node.runs)}</h2>;
      if (node.kind === 'text' && !node.anchor && node.runs.length === 1 && !node.runs[0].href && node.runs[0].text === '个人中心' && index > 0 && nodes[index - 1].kind === 'link') {
        return <span key={node.key} className="oo-forum-crumb">{inline(node.runs)}</span>;
      }
      if (node.kind === 'text') return <p className="oo-forum-text" key={node.key} data-page-anchor={node.anchor}>{inline(node.runs)}</p>;
      if (node.kind === 'image') return <img className={`oo-forum-image${node.small ? ' is-small' : ''}`} key={node.key} src={node.src} alt={node.alt} loading="lazy" referrerPolicy="no-referrer" />;
      if (node.kind === 'link') return <button type="button" className={node.href === '/' ? 'oo-forum-link is-home' : 'oo-forum-link'} key={node.key}
        onClick={() => node.download ? callbacks.current.onDownload(node.href, node.filename) : navigate(node.href)}>
        {!node.download && <ShortcutIcon label={node.label} />}<span>{node.label}</span>{node.download ? <Download size={17} /> : <ChevronRight size={16} />}
      </button>;
      if (node.kind === 'zip') { const context = zipResults[node.context.href] || node.context; return <button type="button" className="oo-forum-link" key={node.key} disabled={blocked || zipBusy} onClick={() => {
        if (!accountStateCurrent) callbacks.current.onLogin();
        else if (context.unlocked && context.cost === 0) void downloadUnlocked(context);
        else setZipDialog(context);
      }}><span>{node.label} · {context.cost > 0 ? `${context.cost} O币` : '免费下载'}</span><Download size={17} /></button>; }
      if (node.kind === 'growth-timeline') return <GrowthTimeline key={node.key} entries={node.entries} onOpen={navigate} />;
      if (node.kind === 'group' && node.message) {
        // Only combine a plain notification header and body. Keep independent links,
        // read-state forms and attachments outside the card's primary button.
        const [heading, ...rest] = node.children;
        const { messageId, detail } = node.message;
        const unread = node.message.unread && !reads.isRead(messageId);
        if (!detail && heading?.kind === 'heading' && heading.runs.length === 1 && !heading.anchor) {
          const title = heading.runs[0];
          const body: string[] = [];
          let index = 0;
          for (const part of rest) {
            if (part.kind !== 'text' || part.anchor || part.runs.some(run => run.href || run.code || run.strong)) break;
            const value = part.runs.map(run => run.text).join('').trim();
            if (value !== node.message.time && value !== node.message.unreadLabel) body.push(value);
            index++;
          }
          return <article className={`oo-forum-message${unread ? ' is-unread' : ''}`} key={node.key} data-page-anchor={node.anchor}>
            <NotificationCard title={title.text} caseUpdate={node.message.caseUpdate} href={node.message.href || title.href} body={body.join('\n')} time={node.message.time}
              staff={noticePages[0]?.kind === 'staff'} unread={unread} unreadLabel={node.message.unreadLabel} messageId={messageId}
              onOpen={href => { if (unread) reads.open(messageId); navigate(href); }} />
            {render(rest.slice(index))}
          </article>;
        }
        // Preserve rich headers, message detail links and independent actions.
        return <section className="oo-forum-group" key={node.key} data-page-anchor={node.anchor}
          data-notice-id={unread ? messageId : undefined}
          onClickCapture={event => {
            if (unread && event.target instanceof Element && event.target.closest('button') && !event.target.closest('form')) reads.open(messageId);
          }}>
          {unread && <span className="oo-inbox-unread"><span />{node.message.unreadLabel || t('未读')}</span>}
          {render(node.children)}
        </section>;
      }
      if (node.kind === 'group' || node.kind === 'list') {
        const stack = node.children.some(child => child.kind === 'group' && child.message);
        const trail = node.children.some(child => child.kind === 'footprint-entry' || child.kind === 'footprint-action');
        return <section className={`oo-forum-${node.kind}${stack ? ' oo-notice-stack' : trail ? ' oo-trail-stack' : ''}`} key={node.key} data-page-anchor={node.anchor}>{render(node.children)}</section>;
      }
      if (node.kind === 'details') return <details className="oo-forum-details" key={node.key} data-page-anchor={node.anchor}><summary>{node.label}<ChevronRight size={15} /></summary><div>{render(node.children)}</div></details>;
      if (node.kind === 'wardrobe') return <Wardrobe key={page?.sourcePath} data={node.data} render={render}
        blocked={!active || blocked || Boolean(busy) || needsReload} open={navigate} />;
      if (node.kind === 'rank-entry') return <RankEntry key={node.key} node={node} open={navigate}>{render(node.children)}</RankEntry>;
      if (node.kind === 'event-entry') return <EventEntry key={node.key} node={node} open={navigate}>{render(node.children)}</EventEntry>;
      if (node.kind === 'event-overview') return <EventOverview key={node.key} node={node}>{render(node.children)}</EventOverview>;
      if (node.kind === 'tabs') return <RankTabs key={node.key} node={node} render={render} />;
      if (node.kind === 'table') return <div className="oo-forum-table" key={node.key}><table><tbody>{node.rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>;
      if (node.kind === 'form' && node.readReceiptFor && reads.isRead(node.readReceiptFor)) return null;
      if (node.kind === 'form') return <div className="oo-form-slot" key={node.key}>{renderForm(node.formKey)}</div>;
      if (node.kind === 'checkin') return <CheckinCard key={node.key} summary={node.summary}>{render(node.children)}</CheckinCard>;
      if (node.kind === 'growth-value') return <div className="oo-growth-value" key={node.key}><Medal size={19} /><span>{t(node.label)}</span><strong>{node.value}</strong>
        {node.meter && <progress aria-label={node.label} value={node.meter.value} max={node.meter.max} />}</div>;
      if (node.kind === 'calendar-grid') return <CalendarGrid key={node.key} cells={node.cells} />;
      if (node.kind === 'calendar-nav') return <div key={node.key} className="oo-month-nav">{render(node.children)}</div>;
      if (node.kind === 'calendar-panel') {
        const state = remote.calendar;
        return <CalendarPanel key={node.key} state={state} blocked={blocked || Boolean(busy)} initial={node.initial} load={key => void expand(key, true)}>
          {render(state?.data?.nodes ?? node.children)}
        </CalendarPanel>;
      }
      if (node.kind === 'calendar') {
        const state = remote.calendar;
        const button = <button key={node.key} type="button" className="oo-month-button" disabled={blocked || Boolean(busy) || node.disabled || state?.loading}
          onClick={() => void expand(node.calendarKey, true)}>{node.label}</button>;
        if (node.inline) return button;
        return <section className="oo-forum-remote" key={node.key}>{button}
          {state?.error && <p role="alert">{state.error}</p>}{state?.data && render(state.data.nodes)}
        </section>;
      }
      if (node.kind === 'discussion') {
        const key = node.discussionKey, state = remote[key];
        const composer = state?.data?.composerKey ? formModels.get(state.data.composerKey) : undefined;
        return <ForumPageDiscussion key={identity + ':' + key} label={node.label} state={state} render={render}
          disabled={blocked || !!busy} load={() => void expand(key, false)}
          composer={accountStateCurrent ? composer : undefined} values={composer && drafts[composer.key]}
          change={(name, value) => { if (composer) update(composer, name, value); }}
          submit={(buttonKey, values) => {
            if (composer && accountStateCurrent && !blocked && !busy && !needsReload)
              void execute({ formKey: composer.key, buttonKey, values });
          }} needsReload={needsReload} />;
      }
      if (node.kind === 'unavailable' && node.reason === '此操作需在论坛网页中完成。') {
        const rest = nodes.filter((n): n is typeof node => n.kind === 'unavailable' && n.reason === node.reason);
        if (rest[0] !== node) return null;
        const url = new URL(path, FORUM_ORIGIN);
        return <details className="oo-forum-details oo-web-only" key={node.key}><summary>
          {t('网页专属操作')} · {rest.length}<ChevronRight size={17} /></summary>
          <div><p>{rest.map(n => n.label).join('、')}</p><small>{t(node.reason)}</small>
          {url.origin === FORUM_ORIGIN && !url.search && <button type="button" className="oo-forum-link"
            onClick={() => void copyText(url.origin + url.pathname)}>{t('复制页面链接')}</button>}</div></details>;
      }
      if (node.kind === 'unavailable') return <div className="oo-forum-unavailable" key={node.key}><strong>{node.label}</strong><p>{node.reason}</p></div>;
      return null;
    });
  }

  const settings = pageCurrent && page?.title === '个人设置';
  return <section className="oo-forum-page" ref={screen} data-settings={settings || undefined} aria-label={pageCurrent && page?.title || '社区功能'}>
    <header className="oo-forum-toolbar"><button type="button" className={settings ? 'oo-account-back' : undefined} aria-label={t("返回")} onClick={goBack}><ArrowLeft size={23} />{settings && t("返回")}</button><strong>{pageCurrent && page?.title || '社区功能'}</strong><ForumPageTools path={path} title={pageCurrent && page?.title || '社区功能'} active={active} disabled={blocked || Boolean(busy) || zipBusy} onTop={() => scroll.current?.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })} /></header>
    <div className="oo-forum-scroll" ref={scroll} aria-busy={loading} inert={Boolean(confirmation || leave)} {...pull.bindings}>
      {pull.indicator}
      {pageCurrent && error && <div className="oo-forum-error" role="alert"><CircleAlert size={18} /><p>{showingPrevious && t('切换失败，仍显示上次的内容。')}{error}</p><button type="button" aria-label={page && !switching ? t('刷新页面数据') : undefined} disabled={loading || Boolean(busy) || zipBusy}
        onClick={() => setRevision(value => value + 1)}>{t(switching ? '重试' : needsReload ? '刷新核对' : page ? '刷新' : '重试')}</button></div>}
      {readingNotices && reads.expired ? <div className="oo-forum-error" role="status"><CircleAlert size={18} /><p>{t('已读状态未同步')}</p>
        <button type="button" onClick={() => setRevision(value => value + 1)}>{t('刷新')}</button></div> :
       readingNotices && reads.failed && <div className="oo-forum-error" role="status"><CircleAlert size={18} /><p>{t('已读状态未同步')}</p>
        <button type="button" onClick={reads.retry}>{t('重试')}</button></div>}
      {pageCurrent && accountStateCurrent && notice && <div className="oo-forum-notice" role="status">{noticeConfirmed ? <Check size={17} /> : <CircleAlert size={17} />}<p>{notice}</p>
        <button type="button" aria-label={t('关闭操作提示')} onClick={() => setNotice('')}><X size={18} /></button></div>}
      {pageCurrent && accountStateCurrent && details.length > 0 && <section className="oo-forum-response"><h2>{t("服务器返回的结果")}</h2><p>{t("此内容仅在当前页面显示，请按需保存。")}</p><pre>{details.join('\n')}</pre></section>}
      {pageCurrent && accountStateCurrent && page?.status === 'ready' && page.emptyCases && !switching &&
        <section className="oo-case-empty">
          <strong><ShieldCheck size={20} aria-hidden="true" />{t('收到案件更新提醒？')}</strong>
          <p>{t('论坛当前没有返回处置或申诉记录。可到站务通知中按时间查看相关说明。')}</p>
          <button type="button" disabled={blocked || Boolean(busy) || zipBusy} onClick={() => navigate('/notice?view=staff')}>
            {t('查看站务通知')}<ChevronRight size={16} aria-hidden="true" />
          </button>
        </section>}
      {(loading && !page) || !pageCurrent ? <div className="oo-forum-state" role="status"><LoaderCircle className="oo-spin" size={26} /><p>{t("正在读取社区数据…")}</p></div> : page?.status === 'login_required' ? <div className="oo-forum-state"><LogIn size={34} /><h2>{t("登录后继续")}</h2><p>{t("此功能需要使用社区账号。")}</p><Button rounded onClick={onLogin}>{t("登录账号")}<ArrowRight size={17} /></Button></div> : page?.status === 'ready' ? render(page.nodes) : error ? null : <div className="oo-forum-state"><CircleAlert size={31} /><h2>{t("当前内容暂未能读取")}</h2><p>{page?.issues.join(' ') || '没有取得已识别的数据，请重新读取后再操作。'}</p><Button rounded tonal onClick={() => setRevision((value) => value + 1)}>{t("重新读取")}<RefreshCw size={16} /></Button></div>}
      {pageCurrent && page?.status === 'ready' && page.issues.map((issue, index) => <p className="oo-forum-unavailable" key={index}>{issue}</p>)}
    </div>
    <ZipUnlockDialog key={`${identity}:${generation.current}`} context={pageCurrent && accountStateCurrent ? zipDialog : null} active={active} onClose={() => setZipDialog(null)} onLogin={onLogin} onWallet={() => { setZipDialog(null); navigate('/account?view=wallet'); }} onReload={() => setRevision(value => value + 1)} onBusyChange={setZipBusy} onComplete={updated => setZipResults(previous => ({ ...previous, [updated.href]: updated }))} />
    {pageCurrent && accountStateCurrent && confirmation && <div className="oo-forum-dialog-backdrop"><section className="oo-forum-dialog" role="dialog" aria-modal="true" aria-label={t("确认操作")}><h2>{t('footprint' in confirmation ? confirmation.footprint.label : '确认操作')}</h2><p>{confirmation.confirmation}</p><footer><Button rounded tonal onClick={() => setConfirmation(null)}>{t("取消")}</Button><Button rounded onClick={() => void execute(confirmation, true)}>{t("确认执行")}</Button></footer></section></div>}
    {pageCurrent && canProtectDraft && leave && <div className="oo-forum-dialog-backdrop"><section className="oo-forum-dialog" role="dialog" aria-modal="true" aria-label={t("离开未保存表单")}><h2>{t("还有未提交的内容")}</h2><p>{t("离开后，当前输入不会提交到社区。")}</p><footer><Button rounded tonal onClick={() => { setLeave(null); if (pendingSignIn) callbacks.current.onLogin(); }}>{pendingSignIn ? '继续登录' : '继续填写'}</Button><Button rounded onClick={() => { const destination = leave.path; setLeave(null); setDrafts({}); if (destination) follow(destination, leave.section); else callbacks.current.onBack(); }}>{t("放弃输入并离开")}</Button></footer></section></div>}
  </section>;
}
