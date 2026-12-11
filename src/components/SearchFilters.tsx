import { useState, type FormEvent } from 'react';
import { ArrowLeft, RotateCcw, Search } from 'lucide-react';
import type { ForumSearch, Section } from '../lib/forum';
import { useUiText } from '../lib/ui-language';
import './SearchFilters.css';

interface Props {
  sections: Section[]; value: ForumSearch; section?: number; query: string;
  onClose: () => void;
  onApply: (query: string, filters: ForumSearch, section?: number) => void;
}

export default function SearchFilters({ sections, value, section, query, onClose, onApply }: Props) {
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
  return <section className="oo-filter-screen" aria-label={t("高级搜索")}>
    <header><button type="button" aria-label={t("返回")} onClick={onClose}><ArrowLeft size={23} /></button><h1>{t("搜索筛选")}</h1><button type="button" aria-label={t("重置筛选")} onClick={() => { setKeyword(''); setAuthor(''); setBoard(''); setLevel(''); setAttach(''); setScope('topics'); }}><RotateCcw size={20} /></button></header>
    <form onSubmit={submit}>
      <label>{t("关键词")}<input value={keyword} onChange={e => setKeyword(e.target.value)} placeholder={t("搜索帖子或讨论")} autoFocus type="search" /></label>
      <label>{t("作者")}<input value={author} onChange={e => setAuthor(e.target.value)} placeholder={t("作者昵称或 UID")} /></label>
      <label>{t("板块")}<select value={board} onChange={e => setBoard(e.target.value)}><option value="">{t("全部板块")}</option>{sections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>{t("可见等级")}<select value={level} onChange={e => setLevel(e.target.value)}><option value="">{t("全部等级")}</option><option value="public">{t("公开帖子")}</option><option value="restricted">{t("等级受限")}</option>{[1,2,3,4,5,6,7,8,9].map(n => <option key={n} value={n}>Lv{n}</option>)}</select></label>
      <label>{t("附件")}<select value={attach} onChange={e => setAttach(e.target.value)}><option value="">{t("不限")}</option><option value="1">{t("有附件")}</option><option value="0">{t("无附件")}</option></select></label>
      <fieldset><legend>{t("搜索范围")}</legend><label><input type="radio" checked={scope === 'topics'} onChange={() => setScope('topics')} />{t("帖子正文")}</label><label><input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} />{t("正文与评论")}</label></fieldset>
      <button type="submit" className="oo-filter-apply"><Search size={19} />{t("搜索")}</button>
    </form>
  </section>;
}
