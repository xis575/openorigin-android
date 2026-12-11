import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, CircleAlert, Coins, LoaderCircle, LogIn, RefreshCw, Wallet, X } from 'lucide-react';
import { CoinError, submitCoins, type CoinContext } from '../lib/coins';
import { useUiText } from '../lib/ui-language';
import './CoinPanel.css';

export interface CoinPanelProps {
  context: CoinContext | null;
  loading?: boolean;
  error?: string;
  active?: boolean;
  onLogin: () => void;
  onRefresh: () => void;
  onUpdate: (context: CoinContext) => void;
  onWallet: () => void;
  onModalChange?: (open: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
}

export default function CoinPanel({ context, loading = false, error = '', active = true, onLogin, onRefresh, onUpdate, onWallet, onModalChange, onBusyChange }: CoinPanelProps) {
  const { t } = useUiText();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [target, setTarget] = useState(1);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [message, setMessage] = useState('');
  const [blockedContext, setBlockedContext] = useState<CoinContext | null>(null);
  const [balanceRejected, setBalanceRejected] = useState(false);
  const [loginRequired, setLoginRequired] = useState(false);
  const inFlight = useRef(false);
  const request = useRef<AbortController | null>(null);
  const live = useRef(true);
  const panel = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const helpId = useId();
  const needsReload = context !== null && blockedContext === context;
  const guest = context?.mode === 'guest' || context?.status === 'login_required' || loginRequired;
  const balance = context?.balance;
  const cost = target - (context?.myCoins || 0);
  const insufficient = balanceRejected || balance !== undefined && balance < cost;
  const canTip = context?.status === 'ready' && context.mode === 'member' && context.authenticated && !context.locked && context.enabled && context.myCoins < 2 && !error;
  const missingContext = context?.status === 'unsupported' || context?.mode === 'unavailable' || context?.mode === 'member' && !context.enabled && context.myCoins < 2;
  const restricted = loading || busy || !active;

  useEffect(() => { onModalChange?.(dialogOpen); return () => onModalChange?.(false); }, [dialogOpen, onModalChange]);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);

  useEffect(() => {
    live.current = true;
    setDialogOpen(false); setActionError(''); setMessage('');
    return () => { live.current = false; request.current?.abort(); };
  }, [context?.sourcePath, context?.topicId]);

  useEffect(() => {
    if (inFlight.current) return;
    setDialogOpen(false); setActionError(''); setBalanceRejected(false); setLoginRequired(false);
    setTarget(Math.min(2, (context?.myCoins || 0) + 1));
  }, [context]);

  useEffect(() => {
    if (!dialogOpen) return;
    const back = (event: Event) => {
      if (!active || panel.current?.closest('[inert],[aria-hidden="true"]')) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      if (!inFlight.current) setDialogOpen(false);
    };
    const navigate = (event: Event) => {
      if (!active || !inFlight.current || panel.current?.closest('[inert],[aria-hidden="true"]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
    };
    window.addEventListener('openorigin:back', back, true);
    window.addEventListener('openorigin:navigate', navigate, true);
    return () => {
      window.removeEventListener('openorigin:back', back, true);
      window.removeEventListener('openorigin:navigate', navigate, true);
    };
  }, [dialogOpen, active]);

  useEffect(() => {
    if (!dialogOpen) return;
    dialog.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    return () => { if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); };
  }, [dialogOpen]);

  function openDialog() {
    if (!canTip || restricted || needsReload) return;
    setTarget(Math.min(2, context!.myCoins + 1)); setActionError(''); setBalanceRejected(false); setDialogOpen(true);
  }

  function closeDialog() { if (!inFlight.current) setDialogOpen(false); }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeDialog(); }
    if (event.key !== 'Tab') return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const first = buttons[0], last = buttons.at(-1);
    const next = event.shiftKey && document.activeElement === first ? last : !event.shiftKey && document.activeElement === last ? first : undefined;
    if (next) { event.preventDefault(); next.focus(); }
    else if (!buttons.length) event.preventDefault();
  }

  async function confirm() {
    if (!context || !canTip || restricted || inFlight.current || needsReload || balance === undefined || insufficient || cost <= 0) return;
    const current = new AbortController(); request.current = current; inFlight.current = true;
    setBusy(true); setActionError(''); setMessage('');
    try {
      const result = await submitCoins(context, target, { confirmed: true, signal: current.signal });
      if (!live.current || current.signal.aborted) return;
      setBlockedContext(context); setDialogOpen(false); setMessage(result.message); onUpdate(result.context);
    } catch (failure) {
      if (!live.current || current.signal.aborted) return;
      const known = failure instanceof CoinError;
      setActionError(known ? failure.message : '投币结果暂未确认，请刷新核对投币记录和余额后再操作。');
      if (!known || failure.requiresReload || ['uncertain', 'network', 'conflict', 'context_expired'].includes(failure.code)) setBlockedContext(context);
      if (known && failure.code === 'insufficient_balance') setBalanceRejected(true);
      if (known && failure.code === 'login_required') setLoginRequired(true);
    } finally {
      inFlight.current = false;
      if (live.current && !current.signal.aborted) setBusy(false);
    }
  }

  function wallet() { if (!inFlight.current) { setDialogOpen(false); onWallet(); } }
  function refresh() { if (!inFlight.current) { setDialogOpen(false); onRefresh(); } }
  const distribution = Object.entries(context?.distribution || {}).filter(([, count]) => count > 0).sort(([a], [b]) => Number(a) - Number(b));

  return <section ref={panel} className="oo-coin-panel" aria-label={t("帖子投币")} aria-busy={busy || loading}>
    <header className="oo-coin-heading"><span><Coins size={20} /><strong>{t("投币支持")}</strong></span>{context && <span className="oo-coin-total">{context.totalCoins.toLocaleString('zh-CN')} 枚 O币<span> · {context.tipperCount.toLocaleString('zh-CN')} 人</span></span>}</header>
    {context && <div className="oo-coin-summary"><p>{context.myCoins ? `你已为这篇帖子投了 ${context.myCoins} 枚 O币` : t("让有用的分享得到更多支持")}</p>{balance !== undefined && !guest && <button type="button" disabled={restricted} onClick={wallet}><Wallet size={14} />余额 {balance.toLocaleString('zh-CN')}</button>}</div>}
    {loading && <p className="oo-coin-status" role="status"><LoaderCircle size={16} className="oo-spin" />{t("正在读取投币信息…")}</p>}
    {error && <p className="oo-coin-error" role="alert"><CircleAlert size={16} />{error}</p>}
    {message && <p className="oo-coin-success" role="status"><Check size={16} />{message}</p>}
    {actionError && !dialogOpen && <p className="oo-coin-error" role="alert"><CircleAlert size={16} />{actionError}</p>}
    {distribution.length > 0 && <details className="oo-coin-distribution"><summary>{t("投币分布")}<ChevronDown size={15} /></summary><div>{distribution.map(([amount, count]) => <p key={amount}><span>投 {amount} 枚</span><strong>{count.toLocaleString('zh-CN')} 人</strong></p>)}</div></details>}
    <div className="oo-coin-actions">{guest ? <button type="button" className="oo-coin-primary" disabled={restricted} onClick={onLogin}><LogIn size={17} />{t("登录后投币")}</button> : canTip && !needsReload ? <button ref={trigger} type="button" className="oo-coin-primary" disabled={restricted} onClick={openDialog}><Coins size={17} />{context!.myCoins === 1 ? t("再投 1 枚") : t("投币支持")}</button> : context && !loading && <p className="oo-coin-reason">{context.myCoins >= 2 ? t("你已投满 2 枚，感谢支持") : context.reason || t("当前帖子暂不可投币")}</p>}
      {(needsReload || error || (!context || missingContext) && !loading) && <button type="button" className="oo-coin-text" disabled={restricted} onClick={refresh}><RefreshCw size={16} />{t("重新核对投币信息")}</button>}
    </div>
    {dialogOpen && context && <div className="oo-coin-shade"><section ref={dialog} className="oo-coin-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={helpId} aria-busy={busy} onKeyDown={keyboard}>
      <header><h2 id={titleId}><Coins size={22} />{t("确认投币")}</h2><button type="button" aria-label={t("关闭投币确认")} disabled={busy} onClick={closeDialog}><X size={21} /></button></header>
      <p id={helpId}>{t("每篇帖子最多投 2 枚 O币。投币后不能撤回，请确认本次扣币。")}</p>
      <div className="oo-coin-choices" aria-label={t("选择累计投币数量")}>{[1, 2].filter(amount => amount > context.myCoins).map(amount => <button type="button" key={amount} aria-pressed={target === amount} disabled={busy || needsReload} onClick={() => { setTarget(amount); setActionError(''); }}><strong>累计 {amount} 枚</strong><span>本次投 {amount - context.myCoins} 枚</span>{target === amount && <Check size={16} />}</button>)}</div>
      <dl className="oo-coin-balance"><div><dt>{t("当前余额")}</dt><dd>{balance === undefined ? t("待核对") : `${balance.toLocaleString('zh-CN')} O币`}</dd></div><div><dt>{t("本次扣除")}</dt><dd className="oo-coin-cost">{cost} O币</dd></div>{balance !== undefined && balance >= cost && <div><dt>{t("投币后余额")}</dt><dd>{(balance - cost).toLocaleString('zh-CN')} O币</dd></div>}</dl>
      {insufficient && <p className="oo-coin-error" role="alert">{t("O币余额不足，请到钱包查看余额与明细。")}</p>}
      {actionError && <p className="oo-coin-error" role="alert"><CircleAlert size={16} />{actionError}</p>}
      {needsReload && <p className="oo-coin-status">{t("请先核对最新投币记录和余额，避免重复扣币。")}</p>}
      <footer>{busy ? <p className="oo-coin-status" role="status"><LoaderCircle className="oo-spin" size={17} />{t("正在等待投币结果，请稍候…")}</p> : <>
        <button type="button" className="oo-coin-text" onClick={closeDialog}>{t("取消")}</button>
        {needsReload && insufficient && <button type="button" className="oo-coin-text" disabled={loading} onClick={refresh}>{t("刷新核对")}</button>}
        {guest ? <button type="button" className="oo-coin-primary" onClick={() => { setDialogOpen(false); onLogin(); }}>{t("重新登录")}</button> : insufficient ? <button type="button" className="oo-coin-primary" onClick={wallet}><Wallet size={17} />{t("查看钱包")}</button> : needsReload || balance === undefined ? <button type="button" className="oo-coin-primary" disabled={loading} onClick={refresh}><RefreshCw size={16} />{t("刷新核对")}</button> : <button type="button" className="oo-coin-primary" disabled={restricted} onClick={() => void confirm()}>确认投币，扣除 {cost} O币</button>}
      </>}</footer>
    </section></div>}
  </section>;
}
