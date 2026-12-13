import { useState, type ReactNode } from 'react';
import { Check, LogIn, RotateCcw, UserRound } from 'lucide-react';
import { useUiText } from '../lib/ui-language';
import type { AppPageNode } from '../lib/app-page';
import type { WardrobeData } from '../lib/wardrobe';
import './Wardrobe.css';

type Item = WardrobeData['groups'][number]['items'][number];
type Art = NonNullable<WardrobeData['current']['frame']>;

function Preview({ art, size = 64 }: { art: Art; size?: number }) {
  const [failed, setFailed] = useState('');
  if (art.type === 'title') return <span className="oo-closet-title" data-tone={art.tone}>
    {art.image && <img alt="" src={art.image} />}<bdi>{art.name}</bdi>
  </span>;
  return <span className="oo-closet-frame" data-whale={art.whale || undefined} style={{ width: size, height: size }}>
    {art.avatar && art.avatar !== failed
      ? <img className="face" alt="" src={art.avatar} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(art.avatar!)} />
      : <UserRound className="face" aria-hidden="true" />}
    {art.image && <img className="rim" src={art.image} alt="" referrerPolicy="no-referrer" />}
  </span>;
}

interface Props {
  data: WardrobeData;
  render: (nodes: AppPageNode[]) => ReactNode;
  blocked: boolean;
  open: (path: string, section?: boolean) => void;
}

export default function Wardrobe({ data, render, blocked, open }: Props) {
  const { t } = useUiText();
  const [choice, setChoice] = useState<{ id: string; size?: number }>();
  const items = data.groups.flatMap(group => group.items);
  const initial = items.find(item => item.selected) || items[0];
  const selected = items.find(item => item.id === choice?.id && !item.disabled) || initial;
  const { current } = data;
  const size = choice?.size && selected.sizes.includes(choice.size) ? choice.size
    : selected.sizes.includes(64) ? 64 : selected.sizes[0];
  const select = (item: Item) => setChoice(previous => ({ id: item.id, size: previous?.size }));

  return <section className="oo-closet" aria-label={data.heading}>
    {data.tabs.length > 0 && <nav aria-label={data.category}>{data.tabs.map(tab =>
      <button type="button" key={tab.path} disabled={blocked || tab.disabled} aria-current={tab.current ? 'page' : undefined}
        onClick={() => { if (!tab.current) open(tab.path, true); }}>{t(tab.label)}</button>)}</nav>}
    <section className="oo-closet-member" aria-label={t('当前佩戴')}>
      {current.frame && <Preview art={current.frame} />}
      <div><strong>{current.name}</strong>{current.title && <Preview art={current.title} />}
        {current.info && <p>{current.info}</p>}{current.summary && <p>{current.summary}</p>}</div>
      {data.login && <button type="button" disabled={blocked} onClick={() => open('/login')}><LogIn size={17} />{data.login}</button>}
      {render(data.actions)}
    </section>

    <div className="oo-fitting" aria-label={t('装扮预览')}>
      <div className="oo-fitting-preview" key={selected.id}>
        <Preview art={selected} size={size} />
        {selected.sizes.length > 1 && <div className="oo-fitting-sizes">{selected.sizes.map(value =>
          <button key={value} type="button" aria-label={value + 'px'} aria-pressed={value === size} disabled={blocked}
            onClick={() => setChoice({ id: selected.id, size: value })}>{value}</button>)}</div>}
      </div>
      <div><div aria-live="polite" aria-atomic="true">
        <strong>{selected.name}</strong><p>{selected.condition || selected.status}</p>
      </div>
        <p>{t('预览不会改变当前佩戴')}</p>
        <button type="button" disabled={blocked || !choice} onClick={() => setChoice(undefined)}>
          <RotateCcw size={15} aria-hidden="true" />{t('恢复预览')}
        </button>
      </div>
    </div>
    {data.tagline && <p className="oo-closet-note">{data.tagline}</p>}
    {data.groups.map((group, index) => <section className="oo-closet-group" key={index} aria-label={group.title}>
      <h2>{group.title}</h2>{group.text && <p>{group.text}</p>}
      <div>{group.items.map(item => {
        const trying = item.id === selected.id;
        return <article key={item.id} className={trying ? 'is-selected' : undefined}>
          <button type="button" aria-pressed={trying} disabled={blocked || item.disabled} onClick={() => select(item)}
            aria-label={t('试戴') + item.name}>
            <Preview art={item} />
            <span>{trying && <Check size={15} aria-hidden="true" />}{t(trying ? '正在试戴' : '试戴')}</span>
          </button>
          {item.label && <small>{item.label}</small>}
          <h3>{item.name}</h3>{item.description && <p>{item.description}</p>}
          {item.condition && <strong>{item.condition}</strong>}
          {item.status && item.condition !== item.status && <p>{item.status}</p>}
          {render(item.actions)}
        </article>;
      })}</div>
      {group.note && <p className="oo-closet-note">{group.note}</p>}
    </section>)}
    {data.note && <p className="oo-closet-note">{data.note}</p>}
  </section>;
}
