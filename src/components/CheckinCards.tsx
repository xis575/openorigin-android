import { useState, type ReactNode } from 'react';
import { CalendarDays, CalendarCheck2, Check, ChevronDown, CircleHelp, Flame, LoaderCircle, Medal, RotateCw } from 'lucide-react';
import type { AppPageDiscussion } from '../lib/app-page';
import type { CalendarCell, CheckinSummary } from '../lib/checkin';
import { useUiText } from '../lib/ui-language';
import './CheckinCards.css';

export function CheckinCard({ summary, children }: { summary: CheckinSummary; children: ReactNode }) {
  const { t } = useUiText();
  const [expanded, setExpanded] = useState(false);
  const streak = summary.summary.match(/^(?:已)?连续签到\s*(\d+)\s*天[。！!]?$/)?.[1];
  return <section className="oo-daily" aria-label={t('每日签到')}>
    <div className="oo-daily-head">
      <div className="oo-daily-title"><CalendarCheck2 size={21} /><strong>{t('每日签到')}</strong>
        {summary.signed && <span><Check size={16} />{t('今日已签到')}</span>}
      </div>
      {(streak || summary.experience) && <div className="oo-daily-stats">
        {streak && <div><span><Flame size={16} />{t('连续签到')}</span><strong>{streak}<small>{t('天')}</small></strong></div>}
        {summary.experience && <div><span><Medal size={16} />{t('累计经验')}</span><strong>{summary.experience}</strong></div>}
      </div>}
      {!streak && summary.summary && <p>{summary.summary}</p>}
      {summary.reward && <p className="oo-daily-reward">{summary.reward}</p>}
    </div>
    {children}
    {summary.rules.length > 0 && <div className="oo-daily-rules">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <CircleHelp size={18} />{t('签到奖励规则')}<ChevronDown size={18} />
      </button>
      {expanded && summary.rules.map((rule, index) => <p key={index}>{rule}</p>)}
    </div>}
  </section>;
}

export function CalendarGrid({ cells }: { cells: CalendarCell[] }) {
  const { t } = useUiText();
  return <section className="oo-days" aria-label={t('签到日历')}>
    <div>{cells.map((cell, index) => {
      const type = cell.weekday ? 'week' : cell.signed ? 'signed' : '';
      const label = [cell.label || cell.day, cell.today && t('今天'), cell.signed && t('已签到')].filter(Boolean).join(' · ');
      return <span className={type} key={index} aria-label={label || undefined} aria-current={cell.today ? 'date' : undefined}>
        {cell.day}{cell.signed && <Check size={11} strokeWidth={3} aria-hidden="true" />}
      </span>;
    })}</div>
    <footer><span><Check size={14} />{t('已签到')}</span><span><i />{t('今天')}</span></footer>
  </section>;
}

interface CalendarProps {
  initial?: string;
  blocked: boolean;
  state?: { loading?: boolean; data?: AppPageDiscussion; error?: string; requested?: string };
  load: (key: string) => void;
  children: ReactNode;
}

export function CalendarPanel({ initial, state, blocked, load, children }: CalendarProps) {
  const { t } = useUiText();
  const [open, setOpen] = useState(!initial);
  const visible = open && (!initial || !!state);
  function toggle() {
    if (!visible && initial && !state) load(initial);
    setOpen(!visible);
  }
  return <section className="oo-daily-calendar">
    <button type="button" aria-expanded={visible} onClick={toggle} disabled={!visible && !state && blocked}>
      <CalendarDays size={19} />{t('签到日历')}
      {state?.loading ? <LoaderCircle size={18} className="oo-spin" /> : <ChevronDown size={18} />}
    </button>
    {visible && <div aria-busy={state?.loading}>
      {state?.error && <div className="oo-forum-error" role="alert"><p>{state.error}</p>
        {state.requested && <button type="button" disabled={blocked} onClick={() => load(state.requested!)}><RotateCw size={15} />{t('重试')}</button>}
      </div>}
      {children}
    </div>}
  </section>;
}
