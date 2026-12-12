import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, BookOpen, CircleAlert, CircleDollarSign, Clock3, Coins, History, LoaderCircle, LogIn, RefreshCw, Wallet } from 'lucide-react';
import type { HomeData } from '../lib/forum';
import { loadWallet, WalletError, type WalletData, type WalletRuleGroup } from '../lib/wallet';
import './WalletPage.css';

export interface WalletPageProps {
  onBack: () => void;
  onLogin: () => void;
  onNavigate: (path: string) => void;
  user?: HomeData['user'];
  active?: boolean;
}
type Tab = 'ledger' | 'rules';

function Rules({ group }: { group: WalletRuleGroup }) {
  return <section className="oo-wallet-rule-group"><h3>{group.title}</h3>{group.description && <p className="oo-wallet-muted">{group.description}</p>}
    {group.rules.length ? <div className="oo-wallet-rule-list">{group.rules.map((rule, index) => <article className="oo-wallet-rule" key={`${index}-${rule.name}`}>
      <div className="oo-wallet-rule-heading"><h4>{rule.name}</h4><strong>{rule.amount}</strong></div>
      {rule.description && <p>{rule.description}</p>}{rule.amountDescription && <p className="oo-wallet-rule-note">{rule.amountDescription}</p>}
      <div className="oo-wallet-rule-progress"><Clock3 size={14} aria-hidden="true" /><span>{rule.progress}</span></div>
    </article>)}</div> : <p className="oo-wallet-muted">社区暂未提供此类规则。</p>}
  </section>;
}

export default function WalletPage({ onBack, onLogin, onNavigate, user, active = true }: WalletPageProps) {
  const owner = user?.profileUrl;
  const [snapshot, setSnapshot] = useState<{ owner?: string; wallet: WalletData } | null>(null);
  const wallet = snapshot?.owner === owner ? snapshot?.wallet : undefined;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<WalletError | null>(null);
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<Tab>('ledger');
  const screen = useRef<HTMLElement>(null);
  const instance = useId();
  const usable = () => active && !screen.current?.closest('[inert],[aria-hidden="true"]');

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setLoading(true); setError(null);
    setSnapshot(previous => previous?.owner === owner ? previous : null);
    loadWallet(controller.signal).then(value => { if (!controller.signal.aborted) setSnapshot({ owner, wallet: value }); }).catch(failure => {
      if (controller.signal.aborted) return;
      setSnapshot(null);
      setError(failure instanceof WalletError ? failure : new WalletError('钱包暂未能加载，请稍后重试。', 'network'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, user?.profileUrl, active]);

  useEffect(() => {
    if (!active) return;
    const updated = () => setRevision(value => value + 1);
    window.addEventListener('openorigin:wallet-updated', updated);
    return () => window.removeEventListener('openorigin:wallet-updated', updated);
  }, [active]);

  const refresh = () => { if (usable() && !loading) setRevision(value => value + 1); };
  function changeTab(event: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: Tab = event.key === 'Home' ? 'ledger' : event.key === 'End' ? 'rules' : tab === 'ledger' ? 'rules' : 'ledger';
    setTab(next);
    screen.current?.querySelector<HTMLButtonElement>(`[data-wallet-tab="${next}"]`)?.focus();
  }

  return <section className="oo-wallet-page" ref={screen} aria-label="钱包">
    <header className="oo-wallet-toolbar"><button type="button" aria-label="返回" onClick={() => { if (usable()) onBack(); }}><ArrowLeft size={23} /></button><h1>钱包</h1>{(!error || error.code === 'login_required') && <button type="button" aria-label="刷新钱包" disabled={loading || !active} onClick={refresh}><RefreshCw size={20} className={loading ? 'oo-spin' : ''} /></button>}</header>
    <main className="oo-wallet-scroll" aria-busy={loading}>
      {loading && !wallet ? <div className="oo-wallet-state" role="status"><LoaderCircle size={28} className="oo-spin" /><h2>正在读取钱包</h2><p>同步社区余额与资金明细…</p></div> : error ? <div className="oo-wallet-state" role={error.code === 'login_required' ? 'status' : 'alert'}>
        {error.code === 'login_required' ? <LogIn size={34} /> : <CircleAlert size={34} />}<h2>{error.code === 'login_required' ? '登录后查看钱包' : '钱包暂未能加载'}</h2><p>{error.message}</p>
        <button type="button" className="oo-wallet-action" onClick={() => { if (!usable()) return; if (error.code === 'login_required') onLogin(); else refresh(); }}>{error.code === 'login_required' ? '登录社区账号' : '重新读取'}</button>
      </div> : wallet && <>
        <section className="oo-wallet-balance" aria-label={wallet.balance.label}>
          <div><p>{wallet.balance.label}</p><strong>{wallet.balance.value}</strong><span>社区钱包</span></div>
          <span className="oo-wallet-emblem" aria-hidden="true"><Wallet size={50} strokeWidth={1.5} /><CircleDollarSign size={25} strokeWidth={1.6} /></span>
        </section>
        <dl className="oo-wallet-totals" aria-label="累计资金统计">{wallet.totals.map((stat, index) => <div key={`${index}-${stat.label}`}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}</dl>
        <div className="oo-wallet-tabs" role="tablist" aria-label="钱包内容">{([{ id: 'ledger', label: '资金明细', Icon: History }, { id: 'rules', label: '获取与使用规则', Icon: BookOpen }] as const).map(item => <button type="button" role="tab" id={`${instance}-${item.id}-tab`} aria-controls={`${instance}-${item.id}-panel`} aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} data-wallet-tab={item.id} key={item.id} onClick={() => setTab(item.id)} onKeyDown={changeTab}><item.Icon size={17} aria-hidden="true" />{item.label}</button>)}</div>
        <section className="oo-wallet-content" role="tabpanel" id={`${instance}-${tab}-panel`} aria-labelledby={`${instance}-${tab}-tab`}>
          {tab === 'ledger' ? wallet.entries.length ? <ol className="oo-wallet-ledger">{wallet.entries.map((entry, index) => <li key={`${index}-${entry.delta}-${entry.meta}`}>
            <span className={`oo-wallet-entry-icon${/^[-−]/.test(entry.delta) ? ' is-spend' : ''}`} aria-hidden="true">{/^[-−]/.test(entry.delta) ? <ArrowUpRight size={21} /> : <ArrowDownLeft size={21} />}</span>
            <div className="oo-wallet-entry-body">{entry.path ? <button type="button" className="oo-wallet-entry-link" onClick={() => { if (usable()) onNavigate(entry.path!); }}>{entry.description}<ArrowUpRight size={13} aria-hidden="true" /></button> : <p>{entry.description}</p>}<span>{entry.meta}</span></div><strong className={/^[-−]/.test(entry.delta) ? 'is-spend' : ''}>{entry.delta}</strong>
          </li>)}</ol> : <div className="oo-wallet-empty"><span aria-hidden="true"><Coins size={30} strokeWidth={1.5} /></span><h2>暂时没有资金明细</h2><p>新的收支记录会显示在这里。</p></div> : <div className="oo-wallet-rules"><Rules group={wallet.earn} /><Rules group={wallet.spend} /></div>}
        </section>
      </>}
    </main>
  </section>;
}
