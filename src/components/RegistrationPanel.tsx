import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from 'konsta/react';
import { ArrowLeft, ArrowRight, CheckCircle2, CircleAlert, Clock3, Github, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { loadHome } from '../lib/forum';
import { FORUM_ORIGIN } from '../lib/native';
import { RegistrationError, loadRegistrationPage, refreshRegistrationCaptcha, registrationMeaningfulLength, startRegistrationGithub, submitRegistrationForm, watchRegistrationStatus, type ApplicationStatus, type RegistrationField, type RegistrationValues, type RegistrationView } from '../lib/registration';
import './RegistrationPanel.css';

export interface RegistrationPanelProps { path?: string; active?: boolean; onBack: () => void; onLogin: () => void; onSuccess: () => void; onOpen: (path: string) => void; onOpenRules?: (path: string) => void }

export default function RegistrationPanel({ path = '/register', active = true, onBack, onLogin, onSuccess, onOpen, onOpenRules }: RegistrationPanelProps) {
  const [view, setView] = useState<RegistrationView | null>(null);
  const [sourcePath, setSourcePath] = useState(path);
  const [values, setValues] = useState<RegistrationValues>({});
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<RegistrationField>();
  const [uncertain, setUncertain] = useState(false);
  const [captchaReady, setCaptchaReady] = useState(false);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [pollNote, setPollNote] = useState('');
  const [waitingGithub, setWaitingGithub] = useState(false);
  const [authorizeUrl, setAuthorizeUrl] = useState('');
  const [completionPath, setCompletionPath] = useState('');
  const [backNotice, setBackNotice] = useState('');
  const screen = useRef<HTMLElement>(null);
  const busyRef = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const finished = useRef(false);
  const viewRef = useRef(view); viewRef.current = view;
  const callbacks = useRef({ onBack, onLogin, onSuccess, onOpen, onOpenRules }); callbacks.current = { onBack, onLogin, onSuccess, onOpen, onOpenRules };
  const formRef = useRef<HTMLFormElement>(null);
  const usable = () => active && !document.hidden && (window as Window & { __openoriginNativeActive?: boolean }).__openoriginNativeActive !== false && !screen.current?.closest('[inert],[aria-hidden="true"],[hidden]');
  function setWorking(value: boolean) { busyRef.current = value; setBusy(value); if (!value) setBackNotice(''); }

  const clearSecrets = useCallback(() => setValues((previous) => ({ ...previous, password: '', rpassword: '', verify: '' })), []);
  const newRequest = useCallback(() => { controller.current?.abort(); const current = new AbortController(); controller.current = current; return current; }, []);
  const finish = useCallback(() => { if (!mounted.current || finished.current) return; finished.current = true; clearSecrets(); callbacks.current.onSuccess(); }, [clearSecrets]);

  const adopt = useCallback((next: RegistrationView) => {
    const previous = viewRef.current;
    if (next.kind === 'form') {
      const oldVersion = previous?.kind === 'form' ? previous.form.hidden.find(([name]) => name === 'registration_version')?.[1] : undefined;
      const newVersion = next.form.hidden.find(([name]) => name === 'registration_version')?.[1];
      if (oldVersion !== newVersion || JSON.stringify(previous?.kind === 'form' ? previous.form.rules : []) !== JSON.stringify(next.form.rules)) setAcceptedRules(false);
      setValues((current) => {
        const updated: RegistrationValues = { ...current, password: '', rpassword: '', verify: '' };
        for (const field of next.form.controls) if (!Object.hasOwn(updated, field.name)) updated[field.name] = field.name === 'identifier' && current.email ? current.email : field.initialValue;
        return updated;
      });
      setCaptchaReady(false); setCaptchaFailed(false);
    } else { clearSecrets(); setUncertain(false); }
    setSourcePath(next.sourcePath); setView(next); setPollNote(''); setCompletionPath('');
  }, [clearSecrets]);

  const load = useCallback(async (nextPath: string) => {
    const current = newRequest(); setLoading(true); setError(''); setErrorField(undefined); setSourcePath(nextPath); clearSecrets();
    try { const next = await loadRegistrationPage(nextPath, current.signal); if (!current.signal.aborted && mounted.current) adopt(next); }
    catch (failure) { if (!current.signal.aborted && mounted.current) { setView(null); setError(failure instanceof Error ? failure.message : '注册页加载失败，请重试。'); } }
    finally { if (!current.signal.aborted && mounted.current) setLoading(false); }
  }, [adopt, clearSecrets, newRequest]);

  useEffect(() => { mounted.current = true; void load(path); return () => { mounted.current = false; controller.current?.abort(); }; }, [load, path]);

  useEffect(() => {
    const back = (event: Event) => {
      if (!usable() || !busyRef.current) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      setBackNotice('当前操作尚未确认，请等待结果后再返回。');
    };
    window.addEventListener('openorigin:back', back, true);
    return () => window.removeEventListener('openorigin:back', back, true);
  }, [active]);

  useEffect(() => {
    const update = () => setSecondsLeft(Math.max(0, Math.ceil((retryUntil - Date.now()) / 1000)));
    update(); if (!retryUntil) return;
    const timer = window.setInterval(update, 1000); return () => window.clearInterval(timer);
  }, [retryUntil]);

  const confirmAccount = useCallback(async (signal?: AbortSignal) => { const home = await loadHome(signal); if (signal?.aborted || !mounted.current) return false; if (home.user) { finish(); return true; } return false; }, [finish]);

  const checkResult = useCallback(async () => {
    const current = newRequest(); setWorking(true); setError(''); clearSecrets();
    try {
      if (await confirmAccount(current.signal)) return;
      const next = await loadRegistrationPage('/register?status=1', current.signal);
      if (!current.signal.aborted && mounted.current) { adopt(next); setWaitingGithub(false); }
    } catch (failure) { if (!current.signal.aborted && mounted.current) setError(failure instanceof Error ? failure.message : '暂时无法查询注册结果。'); }
    finally { if (!current.signal.aborted && mounted.current) setWorking(false); }
  }, [adopt, clearSecrets, confirmAccount, newRequest]);

  useEffect(() => {
    const resume = () => {
      if (busy) return;
      if (waitingGithub || completionPath || uncertain) void checkResult();
      else void confirmAccount().catch(() => {});
    };
    window.addEventListener('openorigin:resume', resume); return () => window.removeEventListener('openorigin:resume', resume);
  }, [checkResult, completionPath, uncertain, waitingGithub, busy, confirmAccount]);



  useEffect(() => {
    if (view?.kind !== 'status') return;
    if (view.status === 'signed_in') { setCompletionPath('/setup'); return; }
    if (view.status !== 'pending') return;
    return watchRegistrationStatus({
      onState: (status: ApplicationStatus) => { if (!mounted.current) return; if (status === 'pending') { setPollNote('正在等待审核，状态会在前台自动更新。'); return; } if (status === 'signed_in') { setCompletionPath('/setup'); callbacks.current.onOpen('/setup'); return; } setPollNote('申请状态已更新，正在重新核对…'); void load('/register?status=1'); },
      onError: (failure) => { if (mounted.current) setPollNote(failure.message); },
      onStopped: () => { if (mounted.current) setPollNote('自动查询已暂停，请手动刷新注册状态。'); },
    });
  }, [confirmAccount, load, view]);

  const updateValue = (name: RegistrationField, value: string) => { setValues((previous) => ({ ...previous, [name]: value })); if (errorField === name) setErrorField(undefined); };
  const currentForm = view?.kind === 'form' ? view.form : null;
  const lockedSubmission = uncertain && currentForm?.kind === 'registration';
  const disabled = loading || busy || secondsLeft > 0;

  function refreshCaptcha() {
    if (busy || !currentForm) return;
    try { setView({ kind: 'form', sourcePath: view!.sourcePath, form: refreshRegistrationCaptcha(currentForm) }); setValues((previous) => ({ ...previous, verify: '' })); setCaptchaReady(false); setCaptchaFailed(false); }
    catch { setError('验证码刷新失败，请重新加载页面校验。'); }
  }

  async function followRedirect(redirect: string, signal: AbortSignal) {
    const url = new URL(redirect, FORUM_ORIGIN);
    if (url.pathname === '/register') { const next = await loadRegistrationPage(redirect, signal); if (!signal.aborted && mounted.current) adopt(next); return; }
    if (url.pathname === '/login') { callbacks.current.onLogin(); return; }
    if (['/setup', '/github', '/governance', '/appeal'].includes(url.pathname)) { setCompletionPath(redirect); callbacks.current.onOpen(redirect); return; }
    if (await confirmAccount(signal)) return;
    if (!signal.aborted && mounted.current) { setCompletionPath(redirect); setUncertain(true); setError('服务器已处理提交，请继续完成后续步骤或查询账号状态。'); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!currentForm || disabled || lockedSubmission) return;
    if (!captchaReady) { setError(captchaFailed ? '验证码未加载，请点击图片重试。' : '验证码正在加载，请稍后提交。'); return; }
    const current = newRequest(); setWorking(true); setError(''); setErrorField(undefined);
    let processed = false;
    let processedRedirect = '';
    try { const result = await submitRegistrationForm(currentForm, values, acceptedRules, current.signal); processed = true; processedRedirect = result.redirect; if (!current.signal.aborted && mounted.current) await followRedirect(result.redirect, current.signal); }
    catch (failure) {
      if (current.signal.aborted || !mounted.current) return;
      if (processed) { setUncertain(true); setCompletionPath(processedRedirect); setError('服务器已处理提交，但后续页面暂未能读取。请先查询注册结果，避免重复提交。'); return; }
      setError(failure instanceof Error ? failure.message : '提交结果暂无法确认，请先查询。');
      if (failure instanceof RegistrationError) {
        setErrorField(failure.field); if (failure.retryAfter) setRetryUntil(Date.now() + failure.retryAfter * 1000);
        if (failure.code === 'uncertain') setUncertain(true);
        if (failure.code === 'session_expired') { try { adopt(await loadRegistrationPage(currentForm.sourcePath, current.signal)); } catch { setCompletionPath(currentForm.sourcePath); } }
        else if (failure.code !== 'invalid_field') { setView({ kind: 'form', sourcePath: currentForm.sourcePath, form: refreshRegistrationCaptcha(currentForm) }); setCaptchaReady(false); setCaptchaFailed(false); }
        if (failure.field) requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>(`[name="${failure.field}"]`)?.focus());
      } else setUncertain(true);
    } finally { if (!current.signal.aborted && mounted.current) { clearSecrets(); setWorking(false); } }
  }

  async function github() {
    if (!currentForm || disabled || lockedSubmission) return;
    if (!currentForm.github) { callbacks.current.onOpen(currentForm.sourcePath); return; }
    const bridge = window.OpenOriginAndroid;
    const popup = bridge?.beginGithub ? null : window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    const current = newRequest(); setWorking(true); setError(''); clearSecrets();
    try {
      const result = await startRegistrationGithub(currentForm, current.signal);
      if (current.signal.aborted || !mounted.current) { popup?.close(); return; }
      if (result.kind === 'complete') { popup?.close(); await followRedirect(result.location, current.signal); return; }
      setAuthorizeUrl(result.url); setWaitingGithub(true);
      if (bridge?.beginGithub) bridge.beginGithub(result.url); else if (popup) popup.location.replace(result.url);
    } catch (failure) { popup?.close(); if (!current.signal.aborted && mounted.current) { setError(failure instanceof Error ? failure.message : 'GitHub 注册暂不可用，请在完整页面继续。'); const seconds = failure instanceof RegistrationError ? failure.retryAfter : undefined; if (seconds) setRetryUntil(Date.now() + seconds * 1000); if (failure instanceof RegistrationError && failure.code === 'uncertain') setUncertain(true); } }
    finally { if (!current.signal.aborted && mounted.current) setWorking(false); }
  }

  const close = () => { if (!usable()) return; if (busyRef.current) { setBackNotice('当前操作尚未确认，请等待结果后再返回。'); return; } controller.current?.abort(); clearSecrets(); callbacks.current.onBack(); };
  const title = view?.kind === 'status' ? '注册状态' : currentForm?.kind === 'query' ? '查询注册结果' : '注册 openorigin';

  return <section ref={screen} className="oo-registration" aria-label={title}>
    <header className="oo-registration-toolbar"><button type="button" aria-label="返回" onClick={close} disabled={busy}><ArrowLeft size={23} /></button><h1>{title}</h1></header>
    <main className="oo-registration-scroll">
      {loading && <div className="oo-registration-loading" role="status"><LoaderCircle size={18} className="oo-spin" />正在读取注册信息…</div>}
      {backNotice && <div className="oo-registration-loading" role="status"><LoaderCircle size={18} className="oo-spin" />{backNotice}</div>}
      {error && <div className="oo-registration-error" role="alert"><CircleAlert size={18} /><p>{error}</p></div>}
      {uncertain && <div className="oo-registration-uncertain"><strong>先确认结果，再继续操作</strong><p>本次提交可能已经处理。请查询注册结果或登录，避免重复注册。</p><Button rounded tonal onClick={() => void checkResult()} disabled={disabled}>查询提交结果</Button></div>}
      {!view && !loading && <div className="oo-registration-fallback"><p>注册信息暂未能读取，请重新加载后重试。</p><Button rounded tonal onClick={() => void load(sourcePath)}>重新加载</Button><Button rounded clear onClick={() => callbacks.current.onOpen(sourcePath)}>其他注册操作</Button></div>}

      {currentForm && <><p className="oo-registration-intro">{currentForm.kind === 'registration' ? '填写注册资料，加入 openorigin 社区。' : '使用注册时的邮箱、密码和验证码查询结果或登录。'}</p><form ref={formRef} className="oo-registration-form" onSubmit={submit} aria-busy={busy}>
        {currentForm.controls.filter((field) => field.type !== 'checkbox').map((field) => {
          const value = values[field.name] || '';
          const invalid = errorField === field.name;
          if (field.name === 'verify') return <div className="oo-registration-field" key={field.name}><label htmlFor={`registration-${field.name}`}>{field.label}</label><div className="oo-registration-captcha-row"><input id={`registration-${field.name}`} name={field.name} type="text" value={value} onChange={(event) => updateValue(field.name, event.target.value)} required={field.required} maxLength={field.maxLength} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={field.placeholder} aria-invalid={invalid || undefined} disabled={disabled || lockedSubmission} /><button type="button" onClick={refreshCaptcha} disabled={busy} aria-label="刷新验证码"><img key={currentForm.captchaUrl} src={currentForm.captchaUrl} alt="验证码，点击刷新" onLoad={() => { setCaptchaReady(true); setCaptchaFailed(false); }} onError={() => { setCaptchaReady(false); setCaptchaFailed(true); }} /></button></div><p className="oo-registration-help">{captchaFailed ? '图片加载失败，点击图片重试。' : '点击图片可换一张；验证码不区分大小写。'}</p></div>;
          return <div className="oo-registration-field" key={field.name}><label htmlFor={`registration-${field.name}`}>{field.label}</label>{field.type === 'textarea' ? <textarea id={`registration-${field.name}`} name={field.name} value={value} onChange={(event) => updateValue(field.name, event.target.value)} rows={3} required={field.required} maxLength={field.maxLength} placeholder={field.placeholder} aria-invalid={invalid || undefined} disabled={disabled || lockedSubmission} /> : <input id={`registration-${field.name}`} name={field.name} type={field.type} value={value} onChange={(event) => updateValue(field.name, event.target.value)} required={field.required} maxLength={field.maxLength} placeholder={field.placeholder} autoComplete={field.autoComplete} aria-invalid={invalid || undefined} disabled={disabled || lockedSubmission} />}{field.name === 'application' && field.minimumMeaningful ? <p className="oo-registration-help">{registrationMeaningfulLength(value)} / 至少 {field.minimumMeaningful} 字，空白和标点不计入</p> : field.help && <p className="oo-registration-help">{field.help}</p>}</div>;
        })}
        {currentForm.controls.some((field) => field.name === 'accept_rules') && <div className="oo-registration-rules"><label><input name="accept_rules" type="checkbox" checked={acceptedRules} onChange={(event) => { setAcceptedRules(event.target.checked); setErrorField(undefined); }} required disabled={disabled || lockedSubmission} /><span>我已阅读并同意</span></label>{currentForm.rules.map((link) => <button key={link.href} type="button" disabled={busy} onClick={() => { if (!usable() || busyRef.current) return; (callbacks.current.onOpenRules || callbacks.current.onOpen)(link.href); }}>{link.label}</button>)}</div>}
        {secondsLeft > 0 && <p className="oo-registration-help" role="status">请等待 {secondsLeft} 秒后再试。</p>}
        <Button rounded type="submit" disabled={disabled || lockedSubmission} className="oo-registration-submit">{busy ? <><LoaderCircle size={17} className="oo-spin" />正在提交…</> : currentForm.submitLabel}</Button>
      </form><div className="oo-registration-links"><button type="button" onClick={() => void load('/register?status=1')} disabled={busy}>查询注册结果</button><button type="button" onClick={onLogin} disabled={busy}>已有账号？登录</button>{currentForm.kind === 'query' && <button type="button" onClick={() => void load('/register?new=1')} disabled={busy}>填写注册资料</button>}</div>{(currentForm.github || currentForm.githubFallback) && <Button rounded tonal onClick={() => void github()} disabled={disabled || lockedSubmission} className="oo-registration-github"><Github size={19} />{currentForm.kind === 'registration' ? '使用 GitHub 注册' : '用 GitHub 查询 / 登录'}</Button>}</>}

      {view?.kind === 'status' && <section className={`oo-registration-status status-${view.status}`}><div className="oo-registration-status-title">{view.status === 'pending' ? <Clock3 size={26} /> : ['approved', 'signed_in'].includes(view.status) ? <CheckCircle2 size={26} /> : <ShieldCheck size={26} />}<h2>{view.title}</h2></div>{view.detail.map((paragraph, index) => <p key={index}>{paragraph}</p>)}{pollNote && <p className="oo-registration-poll-note" role="status">{pollNote}</p>}<div className="oo-registration-status-actions">{view.links.map((link) => <Button rounded tonal key={`${link.href}-${link.label}`} onClick={() => { const url = new URL(link.href, FORUM_ORIGIN); if (url.pathname === '/login') onLogin(); else if (url.pathname === '/register') void load(link.href); else callbacks.current.onOpen(link.href); }}>{link.label}</Button>)}<Button rounded clear onClick={() => void load('/register?status=1')} disabled={loading}><RefreshCw size={16} />刷新状态</Button>{view.hasOriginalActions && <Button rounded tonal onClick={() => callbacks.current.onOpen(view.sourcePath)}>申请管理</Button>}</div></section>}
      {waitingGithub && <div className="oo-registration-progress"><Github size={22} /><p>请完成 GitHub 授权，返回后会核对注册状态。</p><Button rounded tonal onClick={() => void checkResult()} disabled={busy}>我已完成，查询状态</Button>{authorizeUrl && <button type="button" onClick={() => { if (window.OpenOriginAndroid?.beginGithub) window.OpenOriginAndroid.beginGithub(authorizeUrl); else window.open(authorizeUrl, '_blank', 'noopener,noreferrer'); }}>继续 GitHub 授权<ArrowRight size={15} /></button>}</div>}
      {completionPath && <div className="oo-registration-progress"><p>账号流程还需要完成后续步骤。</p><Button rounded onClick={() => callbacks.current.onOpen(completionPath)}>继续完成<ArrowRight size={17} /></Button><Button rounded clear onClick={() => void checkResult()} disabled={busy}>完成后核对账号状态</Button></div>}
    </main>
  </section>;
}

