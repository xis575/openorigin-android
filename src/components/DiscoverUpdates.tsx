import { useState, useId, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, CheckCheck, ChevronDown, ChevronRight, Clock3, CornerDownRight, ListOrdered, Megaphone, MessagesSquare, Trophy } from 'lucide-react';
import type { FeedControls, HomeData, Post } from '../lib/forum';
import { FORUM_ORIGIN } from '../lib/native';
import { useTopicRead } from '../lib/visited';
import { useUiText } from '../lib/ui-language';
import { BoardControls } from './ExtraPageControls';
import './DiscoverUpdates.css';

type Open = (path: string) => void;
function UpdateRow({ item, open }: { item: Post; open: Open }) {
  const { t } = useUiText();
  const read = useTopicRead(item.id);
  return <button type="button" className={'oo-discover-item' + (read ? ' is-read' : '')} onClick={() => open(item.href)}>
    <span><strong>{read && <CheckCheck size={15} aria-label={t('已读')} />}{item.title}</strong>
      <small><bdi>{item.author}</bdi><time>{item.time}</time></small>
      {item.summary && <span><CornerDownRight size={14} aria-hidden="true" />{item.summary}</span>}
    </span><ChevronRight size={18} aria-hidden="true" />
  </button>;
}

export function DiscoverUpdates({ home, open }: { home: HomeData; open: Open }) {
  const [panel, setPanel] = useState(''), region = useId();
  const { t } = useUiText();
  const tabs = [
    { key: 'topics', label: '最新帖子', icon: Clock3, items: home.latest },
    { key: 'replies', label: '最新回复', icon: MessagesSquare, items: home.recentReplies || [] },
    { key: 'notice', label: '社区公告', icon: Megaphone, items: [] },
  ].filter(tab => tab.key === 'notice' ? home.announcements.length : tab.items.length);
  const current = tabs.find(tab => tab.key === panel);
  if (!tabs.length) return null;
  return <section className="oo-discover" aria-label={t('社区速览')}>
    <nav>{tabs.map(({ key, label, icon: Icon }) => <button type="button" key={key} aria-expanded={key === panel}
      aria-controls={region} onClick={() => setPanel(panel === key ? '' : key)}>
      <Icon size={18} aria-hidden="true" /><span>{t(label)}</span></button>)}
      <button type="button" onClick={() => open('/?view=ranks')}><Trophy size={18} aria-hidden="true" /><span>{t('风云榜')}</span></button>
    </nav>
    <div id={region} hidden={!current} className="oo-discover-rows">
      {current?.key === 'notice' ? home.announcements.map((text, i) => <p key={i}>{text}</p>)
        : current?.items.map((item, i) => <UpdateRow key={item.href + ':' + i} item={item} open={open} />)}
    </div>
  </section>;
}

export function FeedTools({ controls: { jump, orderLinks, boardInfo }, open, children }: { controls: FeedControls; open: Open; children?: ReactNode }) {
  const { t } = useUiText();
  const [editing, setEditing] = useState(false);
  const board = boardInfo && <BoardControls board={boardInfo} open={open} />;
  if (!jump && !orderLinks?.length) return <>{board}{children}</>;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const n = Number(new FormData(event.currentTarget).get('page'));
    if (!jump || !Number.isSafeInteger(n) || n < 1 || n > jump.max) return;
    setEditing(false);
    if (n === jump.current) return;
    const url = new URL(jump.path, FORUM_ORIGIN);
    url.searchParams.set('url', String(n));
    open(url.pathname + url.search);
  }
  return <>{board}<div className="oo-feed-tools">
    {orderLinks?.length ? children : null}
    <div>{!orderLinks?.length && children}{!!orderLinks?.length && <nav aria-label={t('搜索结果排序')}>
      {orderLinks.map(link => <button key={link.path} type="button" aria-pressed={link.active}
        onClick={() => { if (!link.active) open(link.path); }}>{link.title}</button>)}
    </nav>}
    {jump && <button type="button" aria-expanded={editing} aria-label={t('跳转页码')} onClick={() => setEditing(!editing)}>
      <ListOrdered size={16} aria-hidden="true" /><bdi>{jump.current} / {jump.max}</bdi><ChevronDown size={14} aria-hidden="true" />
    </button>}</div>
    {editing && jump && <form onSubmit={submit}>
      <label>{t('跳转页码')}<input type="number" name="page" inputMode="numeric" enterKeyHint="go"
        min={1} max={jump.max} required autoFocus defaultValue={jump.current} onFocus={e => e.target.select()} /> / {jump.max}</label>
      <button type="submit">{t('前往')}<ArrowRight size={16} aria-hidden="true" /></button>
    </form>}
  </div></>;
}
