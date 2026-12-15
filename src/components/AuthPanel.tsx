import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useUiText } from '../lib/ui-language';
import './AuthPanel.css';
import { ArrowLeft, Check, ExternalLink, Eye, EyeOff, Github, LoaderCircle, LockKeyhole, UserRound, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { AuthError, loadLoginSession, refreshLoginCaptcha, startGithubLogin, submitPasswordLogin, type AuthField, type LoginSession } from '../lib/auth';
import { loadHome } from '../lib/forum';
import { openForumPage } from '../lib/native';

export interface AuthPanelProps { onSuccess: () => void; onClose: () => void }

export function AuthPanel({ onSuccess, onClose }: AuthPanelProps) {
  const { t } = useUiText();
  const [session, setSession] = useState<LoginSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [verify, setVerify] = useState('');
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<AuthField>();
  const [captchaReady, setCaptchaReady] = useState(false);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const [waitingGithub, setWaitingGithub] = useState<false | 'signin' | 'recover'>(false);
  const [authorizationUrl, setAuthorizationUrl] = useState('');
  const [completionPath, setCompletionPath] = useState('');
  const [checkAvailable, setCheckAvailable] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const finished = useRef(false);
  const success = useRef(onSuccess);
  success.current = onSuccess;

  const finish = useCallback(() => {
    if (!mounted.current || finished.current) return;
    finished.current = true;
    setPassword('');
    setVerify('');
    success.current();
  }, []);

  const newRequest = useCallback(() => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    return current;
  }, []);

  const reload = useCallback(async () => {
    const current = newRequest();
    setLoading(true); setError(''); setErrorField(undefined); setVerify(''); setPassword('');
    setCaptchaReady(false); setCaptchaFailed(false); setCompletionPath('');
    try {
      const next = await loadLoginSession(current.signal);
      if (!current.signal.aborted && mounted.current) setSession(next);
    } catch (failure) {
      if (current.signal.aborted || !mounted.current) return;
      if (failure instanceof AuthError && failure.code === 'already_authenticated') { finish(); return; }
      setSession(null);
      setError(failure instanceof Error ? failure.message : '登录页加载失败，请重试。');
    } finally { if (!current.signal.aborted && mounted.current) setLoading(false); }
  }, [finish, newRequest]);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => { mounted.current = false; controller.current?.abort(); };
  }, [reload]);

  useEffect(() => {
    if (!retryUntil) { setSecondsLeft(0); return; }
    const update = () => setSecondsLeft(Math.max(0, Math.ceil((retryUntil - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [retryUntil]);

  const refreshCaptcha = useCallback(() => {
    if (!session || busy) return;
    try {
      setSession(refreshLoginCaptcha(session));
      setVerify(''); setCaptchaReady(false); setCaptchaFailed(false);
    } catch { setError('验证码刷新失败，请重新加载登录页。'); }
  }, [busy, session]);

  const verifyCurrentSession = useCallback(async () => {
    const current = newRequest();
    setBusy(true); setError('');
    try {
      const home = await loadHome(current.signal);
      if (!mounted.current || current.signal.aborted) return;
      if (home.user) { finish(); return; }
      setWaitingGithub(false);
      setError('当前尚未登录。请完成授权，或核对账号信息后重试。');
    } catch (failure) {
      if (!current.signal.aborted && mounted.current) setError(failure instanceof Error ? failure.message : '暂时无法确认登录状态，请重试。');
    } finally { if (!current.signal.aborted && mounted.current) setBusy(false); }
  }, [finish, newRequest]);

  useEffect(() => {
    const resume = () => { if (waitingGithub || completionPath) void verifyCurrentSession(); };
    window.addEventListener('openorigin:resume', resume);
    return () => window.removeEventListener('openorigin:resume', resume);
  }, [waitingGithub, completionPath, verifyCurrentSession]);



  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || busy || secondsLeft) return;
    if (!captchaReady) { setError(captchaFailed ? '验证码加载失败，请点击图片重试。' : '验证码正在加载，请稍后提交。'); return; }
    const current = newRequest();
    setBusy(true); setError(''); setErrorField(undefined); setCompletionPath('');
    try {
      const result = await submitPasswordLogin(session, { identifier, password, verify }, current.signal);
      if (!mounted.current || current.signal.aborted) return;
      if (result.authenticated) finish();
      else { setCompletionPath(result.completionPath); setError('账号还需要完成验证，请继续完成后返回。'); }
    } catch (failure) {
      if (!mounted.current || current.signal.aborted) return;
      setError(failure instanceof Error ? failure.message : '登录未完成，请稍后重试。');
      if (failure instanceof AuthError) {
        setErrorField(failure.field);
        if (failure.code === 'uncertain') setCheckAvailable(true);
        if (failure.retryAfter) setRetryUntil(Date.now() + failure.retryAfter * 1000);
        if (failure.code === 'session_expired') {
          try { setSession(await loadLoginSession(current.signal)); }
          catch (reloadFailure) { if (reloadFailure instanceof AuthError && reloadFailure.code === 'already_authenticated') { finish(); return; } }
        } else setSession(refreshLoginCaptcha(session));
      } else setSession(refreshLoginCaptcha(session));
      setCaptchaReady(false); setCaptchaFailed(false); setVerify('');
    } finally {
      if (!current.signal.aborted && mounted.current) { setPassword(''); setBusy(false); }
    }
  }

  async function github(purpose: 'signin' | 'recover') {
    if (!session || busy || secondsLeft) return;
    type GithubBridge = NonNullable<Window['OpenOriginAndroid']> & { beginGithub?: (url: string) => void };
    const bridge = window.OpenOriginAndroid as GithubBridge | undefined;
    const popup = bridge?.beginGithub ? null : window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    const current = newRequest();
    setBusy(true); setPassword(''); setError(''); setCompletionPath('');
    setAuthorizationUrl(''); setWaitingGithub(false);
    try {
      const result = await startGithubLogin(session, current.signal, purpose);
      if (!mounted.current || current.signal.aborted) { popup?.close(); return; }
      if (result.kind === 'complete') {
        popup?.close();
        const home = await loadHome(current.signal);
        if (home.user) finish();
        else if (result.location !== '/login') setCompletionPath(result.location);
        else setError(purpose === 'recover' ? '账号找回尚未完成，请重新尝试。' : 'GitHub 登录尚未完成，请重新尝试。');
        return;
      }
      setAuthorizationUrl(result.url);
      setWaitingGithub(purpose);
      if (bridge?.beginGithub) bridge.beginGithub(result.url);
      else if (popup) popup.location.replace(result.url);
    } catch (failure) {
      popup?.close();
      if (!current.signal.aborted && mounted.current) {
        setError(failure instanceof Error ? failure.message : 'GitHub 授权暂时不可用，请重试。');
        if (failure instanceof AuthError && failure.retryAfter) setRetryUntil(Date.now() + failure.retryAfter * 1000);
      }
    } finally { if (!current.signal.aborted && mounted.current) setBusy(false); }
  }

  const close = () => { controller.current?.abort(); setPassword(''); setVerify(''); onClose(); };
  const disabled = loading || busy || secondsLeft > 0;

  const [reveal, setReveal] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const fieldStatus = (key: AuthField) => ({
    'aria-invalid': Boolean(error && errorField === key),
    'aria-describedby': error && errorField === key ? 'oo-auth-error' : undefined,
  });
  useEffect(() => {
    if (busy || loading) return;
    const target = (completionPath || waitingGithub || checkAvailable) ? statusRef.current : error ? alertRef.current : null;
    target?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, [busy, loading, error, completionPath, waitingGithub, checkAvailable]);
  useEffect(() => {
    if (!password || busy) setReveal(false);
  }, [password, busy]);

  return <section role="dialog" aria-modal="true" aria-label={t('登录 openorigin')} className="oo-signin">
    <header>
      <button type="button" aria-label={t('返回')} onClick={close}><ArrowLeft size={22} /></button>
      <strong>{t('登录')}</strong>
      <button type="button" disabled={busy} onClick={() => openForumPage('/register')}>{t('注册账号')}</button>
    </header>
    <div className="oo-signin-scroll">
      <div className="oo-signin-intro">
        <span aria-hidden="true"><KeyRound size={24} /></span>
        <div><h1>{t('欢迎回到 openorigin')}</h1><p>{t('登录后继续讨论、查看消息和管理收藏。')}</p></div>
      </div>
      {error && <div ref={alertRef} role="alert" id="oo-auth-error">{t(error)}</div>}
      {loading ? <p className="oo-signin-status" role="status"><LoaderCircle size={20} className="oo-spin" />{t('正在读取登录信息…')}</p> : session ? <>
        <form onSubmit={submit} aria-busy={busy} autoComplete="on">
          <label htmlFor="oo-auth-identifier">{t(session.identifierLabel)}</label>
          <div className="oo-signin-field">
            <UserRound size={19} aria-hidden="true" />
            <input name="identifier" id="oo-auth-identifier" type="text" inputMode={session.hidden.login_method === 'email' ? 'email' : session.hidden.login_method === 'uid' ? 'numeric' : 'text'} placeholder={t(session.identifierPlaceholder)} value={identifier} onChange={event => setIdentifier(event.target.value.slice(0, 254))} autoComplete="username" autoCapitalize="none" spellCheck={false} required disabled={disabled} {...fieldStatus('identifier')} />
          </div>
          <label htmlFor="oo-auth-password">{t('密码')}</label>
          <div className="oo-signin-field">
            <LockKeyhole size={18} aria-hidden="true" />
            <input name="password" id="oo-auth-password" type={reveal ? 'text' : 'password'} placeholder={t('输入你的密码')} value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required disabled={disabled} {...fieldStatus('password')} />
            <button type="button" aria-label={t(reveal ? '隐藏密码' : '显示密码')} onMouseDown={e => e.preventDefault()} onClick={() => setReveal(v => !v)} disabled={disabled}>{reveal ? <EyeOff size={20} /> : <Eye size={20} />}</button>
          </div>
          <label htmlFor="oo-auth-verify">{t('验证码')}</label>
          <div className="oo-signin-challenge">
            <div className="oo-signin-field">
              <input name="verify" id="oo-auth-verify" type="text" placeholder={t('右图字符')} value={verify} onChange={event => setVerify(event.target.value.slice(0, 8))} autoComplete="off" autoCapitalize="characters" spellCheck={false} required disabled={disabled} {...fieldStatus('verify')} />
            </div>
            <button type="button" onClick={refreshCaptcha} disabled={disabled} aria-label={t('刷新验证码')}>
              <img key={session.captchaUrl} src={session.captchaUrl} alt={t('验证码，点击刷新')} width={140} height={42} onLoad={event => { setCaptchaReady(event.currentTarget.naturalWidth > 0); setCaptchaFailed(event.currentTarget.naturalWidth < 1); }} onError={() => { setCaptchaReady(false); setCaptchaFailed(true); }} hidden={captchaFailed} />
              {captchaFailed && <><RefreshCw size={16} />{t('点击重试')}</>}
            </button>
          </div>
          <p role="status">{captchaFailed ? t('验证码加载失败，请点击图片重试。') : t('不区分大小写，点图片可换一张。')}</p>
          <button className="oo-signin-primary" type="submit" disabled={disabled || !captchaReady}>
            {busy ? <><LoaderCircle className="oo-spin" size={18} />{t('正在处理…')}</> : secondsLeft ? secondsLeft + t(' 秒后重试') : t('登录')}
          </button>
        </form>
        {session.github && <button className="oo-signin-alt" type="button" onClick={() => void github('signin')} disabled={disabled}><Github size={19} />{t('使用 GitHub 登录')}</button>}
      </> : <button className="oo-signin-primary" type="button" onClick={() => void reload()}><RefreshCw size={17} />{t('重新加载登录页')}</button>}
      {(waitingGithub || completionPath || checkAvailable) && <div ref={statusRef} aria-live="polite" className="oo-signin-next">
        <p>{t(waitingGithub === 'recover' ? '请在官方授权页完成验证，并按照社区提示找回账号。' : waitingGithub ? '完成 GitHub 授权后返回，登录状态会自动更新。' : completionPath ? '完成账号步骤后返回，点击检查登录状态。' : '先检查当前登录状态，避免重复提交。')}</p>
        {completionPath && <button type="button" onClick={() => openForumPage(completionPath)}><ExternalLink size={17} />{t('继续完成账号验证')}</button>}
        {authorizationUrl && !window.OpenOriginAndroid && <a href={authorizationUrl} target="_blank" rel="noopener noreferrer">{t('继续 GitHub 授权')}<ExternalLink size={14} /></a>}
        <button type="button" onClick={() => void verifyCurrentSession()} disabled={busy}><Check size={16} />{t('检查登录状态')}</button>
      </div>}
      <div className="oo-signin-help">
        {session?.githubRecovery && <button type="button" onClick={() => void github('recover')} disabled={disabled}><KeyRound size={16} />{t('通过 GitHub 找回账号')}</button>}
        <button type="button" onClick={() => openForumPage('/appeal')} disabled={busy}>{t('账号申诉')}</button>
      </div>
      <p className="oo-signin-status"><ShieldCheck size={16} />{t('使用论坛原有账号，登录状态与社区保持同步。')}</p>
    </div>
  </section>;
}

export default AuthPanel;
