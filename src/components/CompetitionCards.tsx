import { useId, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronRight, Clock3, Coins, Heart, MessageCircle, Star, Trophy } from 'lucide-react';
import type { AppPageNode } from '../lib/app-page';
import { FORUM_ORIGIN } from '../lib/native';
import { useUiText } from '../lib/ui-language';
import { ReadBadge, useTopicRead } from '../lib/visited';
import { ForumAvatar } from './ForumTopicCard';
import './CompetitionCards.css';

type NodeOf<K> = Extract<AppPageNode, { kind: K }>;

export function RankTabs({ node, render }: { node: NodeOf<'tabs'>; render: (nodes: AppPageNode[]) => ReactNode }) {
  const id = useId();
  const { tabs } = node;
  const [choice, setChoice] = useState<string>();
  const selected = [
    tabs.findIndex(tab => !tab.disabled && tab.label === choice),
    tabs.findIndex(tab => !tab.disabled && tab.selected),
    tabs.findIndex(tab => !tab.disabled),
  ].find(index => index >= 0) ?? 0;
  return <section className="oo-rank-tabs">
    <div role="tablist" aria-label={node.label}>
      {tabs.map((tab, index) => <button type="button" key={index} role="tab" id={id + '-' + index}
        aria-selected={selected === index} aria-controls={id + '-panel'} tabIndex={selected === index ? 0 : -1}
        disabled={tab.disabled} onClick={() => setChoice(tab.label)}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const controls = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
            : (controls.indexOf(event.currentTarget) + (event.key === 'ArrowLeft' ? -1 : 1) + controls.length) % controls.length;
          controls[next].focus();
          controls[next].click();
        }}>{tab.label}</button>)}
    </div>
    <div role="tabpanel" id={id + '-panel'} key={selected} aria-labelledby={id + '-' + selected}>{render(tabs[selected].children)}</div>
  </section>;
}

type EntryProps<K> = { node: NodeOf<K>; open: (href: string) => void; children: ReactNode };

function Position({ value }: { value: string }) {
  const number = /^(?:第\s*)?(\d+)(?:\s*名)?$/.exec(value)?.[1];
  return value ? <span className="oo-rank-position" data-place={number}>{number || value}</span> : null;
}

export function RankEntry({ node, open, children }: EntryProps<'rank-entry'>) {
  const { t } = useUiText();
  const visited = useTopicRead(new URL(node.href, FORUM_ORIGIN).searchParams.get('id'));
  return <div className="oo-rank-entry">
    <button type="button" className={visited ? 'is-read' : undefined} onClick={() => open(node.href)}>
      <Position value={node.position} />
      {node.score && <ForumAvatar name={node.name} src={node.avatar} />}
      <span className="oo-rank-copy">
        <strong>{node.name}</strong>
        <span>
          {!node.score && node.avatar && <ForumAvatar name="" src={node.avatar} />}
          <span>{node.badges.join(' · ')}</span>
          {visited && <><ReadBadge /><span className="sr-only">{t('已读')}</span></>}
        </span>
      </span>
      {node.score && <strong className="oo-rank-score">{node.score}</strong>}
      <ChevronRight size={16} aria-hidden="true" />
    </button>
    {children}
  </div>;
}

export function EventOverview({ node, children }: Omit<EntryProps<'event-overview'>, 'open'>) {
  return <section className="oo-event-overview">
    <header><strong>{node.status}</strong>{node.scope && <span>{node.scope}</span>}</header>
    {node.dates && <div><CalendarDays size={16} aria-hidden="true" />{node.dates}</div>}
    {children}
  </section>;
}

const metrics = new Map([['投币', Coins], ['评分', Star], ['点赞', Heart], ['回复', MessageCircle], ['时间', Clock3]]);
export function EventEntry({ node, open, children }: EntryProps<'event-entry'>) {
  const { t } = useUiText();
  const visited = useTopicRead(node.href ? new URL(node.href, FORUM_ORIGIN).searchParams.get('id') : null);
  const author = node.author, href = node.href;
  return <article className="oo-event-entry">
    {node.prize && <header><Trophy size={17} aria-hidden="true" /><strong>{node.position}</strong><span>{node.prize}</span></header>}
    {href ? <button type="button" className={'oo-event-post' + (visited ? ' is-read' : '')} onClick={() => open(href)}>
      {!node.prize && <Position value={node.position} />}
      <strong>{node.title}</strong>
      <ChevronRight size={16} aria-hidden="true" />
      {visited && <span className="sr-only">{t('已读')}</span>}
    </button> : <p>{node.title}</p>}
    {node.excerpt && <p>{node.excerpt}</p>}
    <div className="oo-event-metrics">
      {node.metrics.map(({ label, value }, index) => {
        const Icon = metrics.get(label);
        return <span key={index}>{Icon && <Icon size={14} aria-hidden="true" />}
          {label && !value.includes(label) && <span className="sr-only">{t(label)} </span>}{value}</span>;
      })}
      {visited && <ReadBadge />}
    </div>
    {author && <button type="button" className="oo-event-author" onClick={() => open(author.href)}>
      <ForumAvatar src={author.avatar} name={author.name} /><span>{author.name}</span><ChevronRight size={15} aria-hidden="true" />
    </button>}
    {children}
  </article>;
}
