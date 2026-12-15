import { useId, useRef, useState, type FormEvent, type Ref } from 'react';
import { ArrowLeft, RotateCcw, Search, X } from 'lucide-react';
import type { ForumSearch, Section } from '../lib/forum';
import { useUiText } from '../lib/ui-language';
import ChoiceGroup from './ChoiceGroup';
import './SearchFilters.css';

interface Props {
  sections: Section[]; value: ForumSearch; section?: number; query: string;
  onClose: () => void;
  onApply: (query: string, filters: ForumSearch, section?: number) => void;
}

export function AppliedFilters({ sections, value, section, query, onApply }: Omit<Props, 'onClose'>) {
  const { t } = useUiText();
  const chips: { key: keyof ForumSearch | 'section'; label: string }[] = [];
  if (section) {
    const name = sections.find(item => item.id === section)?.name || '#' + section;
    chips.push({ key: 'section', label: t('板块') + '：' + name });
  }
  if (value.author) chips.push({ key: 'author', label: t('作者') + '：' + value.author });
  if (value.level) {
    const level = value.level === 'public' ? t('公开帖子') : value.level === 'restricted' ? t('等级受限')
      : t('等级') + '：' + value.level;
    chips.push({ key: 'level', label: level });
  }
  if (value.attach) chips.push({ key: 'attach', label: t(value.attach === '1' ? '有附件' : '无附件') });
  if (value.scope === 'all') chips.push({ key: 'scope', label: t('正文与评论') });
  if (!chips.length) return null;

  function remove(key: keyof ForumSearch | 'section') {
    const next = { ...value };
    if (key !== 'section') delete next[key];
    onApply(query, next, key === 'section' ? undefined : section);
  }

  return <div className="oo-applied-filters" role="group" aria-label={t('当前筛选')}>
    {chips.map(({ key, label }) => <button type="button" key={key} onClick={() => remove(key)} aria-label={t('移除筛选') + '：' + label}>
      <bdi>{label}</bdi><X size={14} aria-hidden="true" />
    </button>)}
    {chips.length > 1 && <button className="oo-clear-filters" type="button" aria-label={t('清除筛选')} onClick={() => onApply(query, {})}>{t('清除筛选')}</button>}
  </div>;
}

function SearchField({ value, onChange, author = false }: {
  value: string; onChange: (next: string) => void; author?: boolean;
}) {
  const { t } = useUiText();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return <div className="oo-filter-field">
    <label htmlFor={id}>{t(author ? '作者' : '关键词')}</label>
    <div>
      <input ref={input} id={id} type="search" autoFocus={!author} autoComplete="off" enterKeyHint="search"
        maxLength={author ? 32 : 128} value={value} onChange={event => onChange(event.target.value)}
        placeholder={t(author ? '作者昵称或 UID' : '搜索帖子或讨论')} />
      {value && <button type="button" aria-label={author ? t('清除') + t('作者') : t('清除关键词')}
        onMouseDown={event => event.preventDefault()} onClick={() => { onChange(''); input.current?.focus(); }}>
        <X size={18} aria-hidden="true" />
      </button>}
    </div>
  </div>;
}

export default function SearchFilters({ ref, sections, value, section, query, onClose, onApply }: Props & { ref?: Ref<HTMLElement> }) {
  const { t } = useUiText();
  const [keyword, setKeyword] = useState(query);
  const [author, setAuthor] = useState(value.author || '');
  const [board, setBoard] = useState(section ? String(section) : '');
  const [level, setLevel] = useState(value.level || '');
  const [attach, setAttach] = useState(value.attach || '');
  const [scope, setScope] = useState(value.scope || 'topics');
  function submit(event: FormEvent) {
    event.preventDefault();
    onApply(keyword.trim(), { author: author.trim() || undefined, level: level || undefined, attach: attach === '1' || attach === '0' ? attach : undefined, scope }, board ? Number(board) : undefined);
  }
  return <section ref={ref} className="oo-filter-screen" aria-label={t("高级搜索")}>
    <header><button type="button" aria-label={t("返回")} onClick={onClose}><ArrowLeft size={23} /></button><h1>{t("搜索筛选")}</h1><button type="button" aria-label={t("重置筛选")} onClick={() => { setKeyword(''); setAuthor(''); setBoard(''); setLevel(''); setAttach(''); setScope('topics'); }}><RotateCcw size={20} /></button></header>
    <form onSubmit={submit}>
      <SearchField value={keyword} onChange={setKeyword} />
      <SearchField author value={author} onChange={setAuthor} />
      <label>{t("板块")}<select value={board} onChange={e => setBoard(e.target.value)}><option value="">{t("全部板块")}</option>{board && !sections.some(item => String(item.id) === board) && <option value={board}>{t("板块")} #{board}</option>}{sections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>{t("可见等级")}<select value={level} onChange={e => setLevel(e.target.value)}><option value="">{t("全部等级")}</option><option value="public">{t("公开帖子")}</option><option value="restricted">{t("等级受限")}</option>{[1,2,3,4,5,6,7,8,9].map(n => <option key={n} value={n}>Lv{n}</option>)}</select></label>
      <ChoiceGroup label={t('附件')} name="attach" value={attach} onChange={next => setAttach(next === '1' || next === '0' ? next : '')}
        options={[{ value: '', label: t('不限') }, { value: '1', label: t('有附件') }, { value: '0', label: t('无附件') }]} />
      <ChoiceGroup label={t('搜索范围')} name="scope" value={scope} onChange={next => setScope(next === 'all' ? 'all' : 'topics')}
        options={[{ value: 'topics', label: t('帖子正文') }, { value: 'all', label: t('正文与评论') }]} />
      <footer><button type="submit" className="oo-filter-apply"><Search size={19} />{t("搜索")}</button></footer>
    </form>
  </section>;
}
