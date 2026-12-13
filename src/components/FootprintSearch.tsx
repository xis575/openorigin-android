import { useRef, useState, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import type { AppPageNode } from '../lib/app-page';
import { useUiText } from '../lib/ui-language';
import './FootprintSearch.css';

interface Props {
  nodes: AppPageNode[];
  render: (visible: AppPageNode[]) => ReactNode;
}

export default function FootprintSearch({ nodes, render }: Props) {
  const { t } = useUiText();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const keyword = query.trim().toLowerCase();
  let count = 0, matches = 0;
  // Only filter recognized rows. Forms, navigation, recording settings, and
  // complex records with additional independent links must remain mounted.
  const filter = (items: AppPageNode[]): AppPageNode[] => items.flatMap(node => {
    if (node.kind === 'footprint-entry') {
      count++;
      if (keyword && ![node.title, node.time].some(value => value.toLowerCase().includes(keyword))) return [];
      matches++;
    }
    if (node.kind === 'group' || node.kind === 'list' || node.kind === 'details') {
      return [{ ...node, children: filter(node.children) }];
    }
    return [node];
  });
  const visible = filter(nodes);
  return <>
    {count > 0 && <div className="oo-trail-search" role="search" aria-label={t('搜索本页足迹')}>
      <div>
        <Search size={19} aria-hidden="true" />
        <input ref={input} type="search" value={query} autoComplete="off" aria-label={t('搜索本页足迹')}
          placeholder={t('搜索本页足迹')} onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" aria-label={t('清除筛选')} onClick={() => { setQuery(''); input.current?.focus(); }}>
          <X size={18} aria-hidden="true" />
        </button>}
      </div>
      <span role="status">{keyword ? matches ? matches + ' / ' + count : t('本页没有匹配的足迹') : null}</span>
    </div>}
    {render(visible)}
  </>;
}
