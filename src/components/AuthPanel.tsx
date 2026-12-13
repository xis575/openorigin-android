import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Button, KonstaProvider, List, ListInput, Navbar, Preloader } from 'konsta/react';
import { ArrowLeft, Check, ExternalLink, Github, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { AuthError, loadLoginSession, refreshLoginCaptcha, startGithubLogin, submitPasswordLogin, type AuthField, type LoginSession } from '../lib/auth';
import { loadHome } from '../lib/forum';
import { openForumPage } from '../lib/native';

export interface AuthPanelProps { onSuccess: () => void; onClose: () => void }

const secondary: CSSProperties = { color: 'var(--oo-secondary)', fontSize: 13, lineHeight: 1.8 };
const inputColors = { bgMaterial: 'bg-[var(--oo-surface-high)]', labelTextMaterial: 'text-[var(--oo-secondary)]', labelTextFocusMaterial: 'text-[var(--oo-primary-strong)]', outlineBorderMaterial: 'border-[var(--oo-outline)]', outlineBorderFocusMaterial: 'border-[var(--oo-primary)]' };

export function AuthPanel({ onSuccess, onClose }: AuthPanelProps) {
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

  return <KonstaProvider theme="material" dark>
    <section role="dialog" aria-modal="true" aria-label="登录 openorigin" style={{ position: 'absolute', inset: 0, zIndex: 80, display: 'flex', flexDirection: 'column', background: 'var(--oo-bg)', color: 'var(--oo-text)' }}>
      <div style={{ flexShrink: 0, paddingTop: 'env(safe-area-inset-top, 0px)' }}><Navbar className="oo-navbar" title="登录" left={<Button type="button" clear rounded inline aria-label="返回" onClick={close}><ArrowLeft size={22} /></Button>} /></div>
      <div style={{ overflow: 'auto', flex: 1, padding: '20px 20px 36px', overscrollBehaviorY: 'contain' }}>
        <div style={{ width: '100%', maxWidth: 480, margin: '0 auto' }}>
          <span style={{ display: 'inline-grid', placeItems: 'center', width: 56, height: 56, borderRadius: 20, color: 'var(--oo-primary-strong)', background: 'var(--oo-primary-soft)' }}><KeyRound size={27} strokeWidth={1.6} /></span>
          <h1 style={{ fontSize: 27, fontWeight: 650, margin: '17px 0 7px', letterSpacing: '-.6px' }}>欢迎回到 openorigin</h1>
          <p style={{ ...secondary, margin: '0 0 22px' }}>登录后继续讨论、查看消息和管理收藏。</p>

          {error && <div role="alert" id="oo-auth-error" style={{ background: 'var(--oo-danger-surface)', color: 'var(--oo-danger)', fontSize: 13, lineHeight: 1.8, borderRadius: 14, padding: '12px 14px', marginBottom: 14, overflowWrap: 'anywhere' }}>{error}</div>}

          {loading ? <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '36px 0', ...secondary }}><Preloader style={{ width: 20, height: 20 }} />正在读取登录信息…</div> : session ? <>
            <form onSubmit={submit} aria-busy={busy} autoComplete="on">
              <List className="!my-0" style={{ margin: 0, background: 'transparent' }}>
                <ListInput colors={inputColors} label={session.identifierLabel} floatingLabel outline name="identifier" inputId="oo-auth-identifier" type="text" inputMode={session.hidden.login_method === 'email' ? 'email' : session.hidden.login_method === 'uid' ? 'numeric' : 'text'} placeholder={session.identifierPlaceholder} value={identifier} onChange={event => setIdentifier(event.target.value.slice(0, 254))} autoComplete="username" autoCapitalize="none" required disabled={disabled} error={errorField === 'identifier'} inputStyle={{ color: 'var(--oo-text)', fontSize: 16 }} />
                <ListInput colors={inputColors} label="密码" floatingLabel outline name="password" inputId="oo-auth-password" type="password" placeholder="输入你的密码" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required disabled={disabled} error={errorField === 'password'} inputStyle={{ color: 'var(--oo-text)', fontSize: 16 }} />
              </List>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0 6px' }}>
                <div style={{ flex: 1, minWidth: 0 }}><List className="!my-0" style={{ margin: 0, background: 'transparent' }}><ListInput colors={inputColors} label="验证码" floatingLabel outline name="verify" inputId="oo-auth-verify" type="text" placeholder="右图字符" value={verify} onChange={event => setVerify(event.target.value.slice(0, 8))} autoComplete="off" autoCapitalize="characters" required disabled={disabled} error={errorField === 'verify'} inputStyle={{ color: 'var(--oo-text)', fontSize: 16 }} /></List></div>
                <button type="button" onClick={refreshCaptcha} disabled={disabled} aria-label="刷新验证码" style={{ width: 140, minWidth: 112, height: 52, padding: 0, border: '1px solid var(--oo-outline)', borderRadius: 12, overflow: 'hidden', background: 'var(--oo-surface)', position: 'relative', flexShrink: 1 }}>
                  <img key={session.captchaUrl} src={session.captchaUrl} alt="验证码，点击刷新" width={140} height={42} onLoad={event => { setCaptchaReady(event.currentTarget.naturalWidth > 0); setCaptchaFailed(event.currentTarget.naturalWidth < 1); }} onError={() => { setCaptchaReady(false); setCaptchaFailed(true); }} style={{ display: captchaFailed ? 'none' : 'block', width: '100%', height: '100%', objectFit: 'contain' }} />
                  {captchaFailed && <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, fontSize: 12, color: 'var(--oo-secondary)' }}><RefreshCw size={15} />点击重试</span>}
                </button>
              </div>
              <p style={{ ...secondary, margin: '0 0 20px', fontSize: 12 }}>验证码不区分大小写，看不清可点击图片刷新。</p>
              <Button type="submit" rounded large disabled={disabled || !captchaReady} style={{ width: '100%', gap: 9 }}>{busy ? <><Preloader style={{ width: 16, height: 16 }} />正在处理…</> : secondsLeft ? `${secondsLeft} 秒后重试` : '登录'}</Button>
            </form>
            {session.github && <Button type="button" rounded outline large onClick={() => void github('signin')} disabled={disabled} style={{ width: '100%', gap: 9, marginTop: 12 }}><Github size={19} />使用 GitHub 登录</Button>}
            {session.githubRecovery && <div style={{ marginTop: 16, padding: '12px 14px 6px', borderRadius: 18, background: 'var(--oo-surface-high)' }}>
              <p style={{ ...secondary, margin: 0 }}>忘记 UID 或密码？可用此前绑定的 GitHub 账号验证身份。</p>
              <Button type="button" clear inline rounded onClick={() => void github('recover')} disabled={disabled} style={{ gap: 7, minHeight: 44, paddingInline: 0 }}>
                <KeyRound size={17} aria-hidden="true" />通过 GitHub 找回账号
              </Button>
            </div>}
          </> : <Button rounded onClick={() => void reload()} style={{ width: '100%', gap: 8 }}><RefreshCw size={17} />重新加载登录页</Button>}

          {completionPath && <Button rounded tonal onClick={() => openForumPage(completionPath)} style={{ width: '100%', gap: 8, marginTop: 12 }}><ExternalLink size={17} />继续完成账号验证</Button>}
          {(waitingGithub || completionPath || checkAvailable) && <div aria-live="polite" style={{ marginTop: 18, padding: 15, borderRadius: 16, background: 'var(--oo-surface)', ...secondary }}>
            <p style={{ margin: '0 0 10px' }}>{waitingGithub === 'recover' ? '请在官方授权页完成验证，并按照社区提示找回账号。' : waitingGithub ? '完成 GitHub 授权后返回，登录状态会自动更新。' : completionPath ? '完成账号步骤后返回，点击检查登录状态。' : '先检查当前登录状态，避免重复提交。'}</p>
            {authorizationUrl && !window.OpenOriginAndroid && <a href={authorizationUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--oo-primary-strong)', display: 'inline-flex', alignItems: 'center', gap: 5, marginBottom: 10 }}>继续 GitHub 授权<ExternalLink size={14} /></a>}
            <Button rounded tonal onClick={() => void verifyCurrentSession()} disabled={busy} style={{ gap: 6 }}><Check size={16} />检查登录状态</Button>
          </div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
            <Button type="button" clear inline rounded onClick={() => openForumPage('/register')} disabled={busy}>注册账号</Button>
            <Button type="button" clear inline rounded onClick={() => openForumPage('/appeal')} disabled={busy}>账号申诉</Button>
          </div>
          <p style={{ ...secondary, display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 11, margin: '24px 0 0' }}><ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 2 }} />使用论坛原有账号，登录状态与社区保持同步。</p>
        </div>
      </div>
    </section>
  </KonstaProvider>;
}

export default AuthPanel;

