import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Coins, Download, LoaderCircle, WalletCards, X } from 'lucide-react';
import { CoinError, submitZipUnlock, type ZipUnlockContext } from '../lib/coins';
import { downloadForumFile } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import './ZipUnlockDialog.css';

interface Props {
  context: ZipUnlockContext | null;
  active?: boolean;
  onClose: () => void;
  onLogin: () => void;
  onWallet: () => void;
  onReload: () => void;
  onComplete: (context: ZipUnlockContext) => void;
  onBusyChange?: (busy: boolean) => void;
}

export default function ZipUnlockDialog({ context, active = true, onClose, onLogin, onWallet, onReload, onComplete, onBusyChange }: Props) {
  const { t } = useUiText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(false);
  const inFlight = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const callbacks = useRef({ onClose, onLogin, onWallet, onReload, onComplete, onBusyChange });
  callbacks.current = { onClose, onLogin, onWallet, onReload, onComplete, onBusyChange };

  useEffect(() => {
    setBusy(false); setError(''); setReload(false); inFlight.current = false;
    return () => { controller.current?.abort(); callbacks.current.onBusyChange?.(false); };
  }, [context]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!context || !active) return;
    const back = (event: Event) => {
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault(); event.stopImmediatePropagation();
      if (!inFlight.current) callbacks.current.onClose();
    };
    const navigate = (event: Event) => { if (inFlight.current) { event.preventDefault(); event.stopImmediatePropagation(); } };
    window.addEventListener('openorigin:back', back, true);
    window.addEventListener('openorigin:navigate', navigate, true);
    return () => { window.removeEventListener('openorigin:back', back, true); window.removeEventListener('openorigin:navigate', navigate, true); };
  }, [context, active]);

  if (!context) return null;
  const insufficient = context.cost > 0 && context.balance !== undefined && context.balance < context.cost;
  const unknownBalance = context.cost > 0 && context.balance === undefined;
  const canSubmit = context.status === 'ready' && context.enabled && !insufficient && !unknownBalance && !reload;
  async function confirm() {
    if (!context || !canSubmit || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    const request = new AbortController(); controller.current = request;
    try {
      const result = await submitZipUnlock(context, { confirmed: true, signal: request.signal });
      if (request.signal.aborted) return;
      window.dispatchEvent(new CustomEvent('openorigin:wallet-updated', { detail: { balance: result.balance } }));
      callbacks.current.onComplete(result.context);
      downloadForumFile(result.downloadPath, context.fileName);
      callbacks.current.onClose();
    } catch (failure) {
      if (request.signal.aborted) return;
      setError(failure instanceof Error ? failure.message : '下载确认未完成，请刷新核对。');
      if (failure instanceof CoinError) { setReload(failure.requiresReload); if (failure.code === 'login_required') callbacks.current.onLogin(); }
    } finally { inFlight.current = false; setBusy(false); controller.current = null; }
  }
  return <div className="oo-zip-shade" hidden={!active}>
    <section role="dialog" aria-modal="true" aria-labelledby="oo-zip-title" className="oo-zip-dialog">
      <header><Download size={23} /><h2 id="oo-zip-title">{context.cost > 0 ? t("解锁并下载附件") : t("下载附件")}</h2><button type="button" aria-label={t("关闭下载确认")} disabled={busy} onClick={onClose}><X size={21} /></button></header>
      <div className="oo-zip-file"><strong>{context.fileName || t("压缩包附件")}</strong>{context.fileSize && <small>{context.fileSize}</small>}</div>
      <dl><div><dt>{t("本次费用")}</dt><dd><Coins size={16} />{context.cost.toLocaleString('zh-CN')} O币</dd></div><div><dt>{t("当前可用")}</dt><dd>{context.balance === undefined ? t("待核对") : `${context.balance.toLocaleString('zh-CN')} O币`}</dd></div></dl>
      <p>{context.cost > 0 ? t("确认后扣除本次费用。同一附件解锁后重复下载免费。") : t("当前附件无需支付 O币。")}</p>
      {context.reason && <p>{context.reason}</p>}
      {(error || insufficient || unknownBalance) && <div className="oo-zip-error" role="alert"><AlertCircle size={17} /><span>{error || (insufficient ? t("O币余额不足，可到钱包查看获取规则。") : t("余额未能确认，请刷新附件信息后继续。"))}</span></div>}
      <footer>
        {context.status === 'login_required' ? <button type="button" className="oo-zip-primary" onClick={onLogin}>{t("登录后继续")}</button> : <>
          {(insufficient || unknownBalance) && <button type="button" disabled={busy} onClick={onWallet}><WalletCards size={17} />{t("查看钱包")}</button>}
          {(reload || unknownBalance) && <button type="button" disabled={busy} onClick={() => { onClose(); onReload(); }}>{t("刷新核对")}</button>}
          <button type="button" disabled={busy} onClick={onClose}>{t("取消")}</button>
          <button type="button" className="oo-zip-primary" disabled={busy || !canSubmit} onClick={() => void confirm()}>{busy ? <><LoaderCircle size={17} className="oo-spin" />{t("确认中")}</> : context.cost > 0 ? `确认支付 ${context.cost} O币` : t("确认下载")}</button>
        </>}
      </footer>
    </section>
  </div>;
}
