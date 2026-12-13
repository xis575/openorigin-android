import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Footprints, Inbox, MailPlus, Megaphone, ShieldCheck, Trophy, UsersRound, ChartNoAxesCombined, CalendarDays } from 'lucide-react';
import type { BoardInfo, ExtraPageControl } from '../lib/extra-page-controls';
import { useUiText } from '../lib/ui-language';
import './ExtraPageControls.css';

type Open = (path: string) => void;
const emptyIcons = { messages: Inbox, account: UsersRound, invites: MailPlus, growth: ChartNoAxesCombined,
  history: Footprints, events: CalendarDays, ranks: Trophy };

export function ExtraPageControls({ control, open }: { control: ExtraPageControl; open: Open }) {
  const Icon = emptyIcons[control.icon];
  return <section className="oo-extra-empty" data-page-anchor={control.anchor}>
    <span aria-hidden="true"><Icon size={25} /></span>
    {control.title && <h3>{control.title}</h3>}
    {control.text && <p>{control.text}</p>}
    {control.links.length > 0 && <footer>{control.links.map(({ label, href }, index) =>
      <button type="button" key={index} onClick={() => open(href)}>{label}<ArrowRight size={16} aria-hidden="true" /></button>)}</footer>}
  </section>;
}

function BoardNotice({ section, notice, open }: { section: string; notice: NonNullable<BoardInfo['notice']>; open: Open }) {
  const { t } = useUiText();
  const region = useId(), paragraph = useRef<HTMLParagraphElement>(null);
  const storageKey = notice.hash && 'o_sec_notice_closed_' + section + '_' + notice.hash;
  const [shown, setShown] = useState(() => {
    try { if (storageKey && localStorage.getItem(storageKey) === '1') return false; } catch { /* Use the site default. */ }
    return notice.open;
  });
  const [long, setLong] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const text = paragraph.current;
    if (!shown || !text) return;
    const measure = () => setLong(text.scrollHeight > 168);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(text);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [shown, notice.body]);

  function toggle() {
    setShown(!shown);
    setFull(false);
    if (!storageKey) return;
    try {
      if (shown) localStorage.setItem(storageKey, '1');
      else localStorage.removeItem(storageKey);
    } catch { /* A disabled store should not prevent reading. */ }
  }
  return <section className="oo-board-notice">
    <button type="button" aria-expanded={shown} aria-controls={region} onClick={toggle}>
      <Megaphone size={17} aria-hidden="true" /><span>{t(notice.title)}</span><ChevronDown size={17} aria-hidden="true" />
    </button>
    <div id={region} hidden={!shown}>
      <p id={region + '-body'} ref={paragraph} className={long && !full ? 'is-clamped' : undefined}>{notice.body}</p>
      {long && <button type="button" aria-expanded={full} aria-controls={region + '-body'} onClick={() => setFull(!full)}>
        {t(full ? '收起长公告' : '展开完整公告')}<ChevronDown size={16} aria-hidden="true" /></button>}
      {notice.links.map(({ label, href }, index) => <button type="button" key={index} onClick={() => open(href)}>
        {label}<ArrowRight size={16} aria-hidden="true" /></button>)}
    </div>
  </section>;
}

export function BoardControls({ board, open }: { board: BoardInfo; open: Open }) {
  const { t } = useUiText();
  return <div className="oo-board-controls">
    {(board.moderators.length > 0 || board.vacancy) && <div className="oo-board-moderators">
      <span><ShieldCheck aria-hidden="true" size={17} />{t('本版版主')}</span>
      {board.moderators.map(({ label, href }) => <button type="button" key={href} onClick={() => open(href)}>
        <bdi>{label}</bdi><ChevronRight size={14} aria-hidden="true" /></button>)}
      {board.vacancy && <small>{board.vacancy}</small>}
    </div>}
    {board.notice && <BoardNotice key={board.section + ':' + board.notice.hash} section={board.section} notice={board.notice} open={open} />}
  </div>;
}
