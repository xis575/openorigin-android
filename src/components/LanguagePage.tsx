import { useState } from 'react';
import { ArrowLeft, Check, Languages, LoaderCircle, RefreshCw, Search, X } from 'lucide-react';
import { UI_LANGUAGES, useUiText } from '../lib/ui-language';
import './LanguagePage.css';

export default function LanguagePage({ onBack }: { onBack: () => void }) {
  const { t, language, status, error, setLanguage, retry, resetLanguage } = useUiText();
  const [query, setQuery] = useState('');
  const lookup = query.trim().toLowerCase();
  const filtered = UI_LANGUAGES.filter(option => [option.label, option.id, option.badge, option.lang, option.edgeTo]
    .some(term => term.toLowerCase().includes(lookup)));
  const selected = UI_LANGUAGES.find(option => option.id === language)!;
  const displayed = status === 'ready' ? selected : UI_LANGUAGES[0];
  return <section className="oo-language-page" aria-label={t('界面语言')} lang={displayed.lang} dir={displayed.rtl ? 'rtl' : 'ltr'}>
    <header><button type="button" aria-label={t('返回')} onClick={onBack}><ArrowLeft size={23} /></button><h1>{t('界面语言')}</h1></header>
    <div className="oo-language-scroll">
      <p className="oo-language-description">{t('仅翻译 App 固定界面文字，帖子、私信、昵称和输入内容保持原样。')}</p>
      <div className={`oo-language-state is-${status}`} aria-label={t('界面语言与翻译状态')} role={status === 'error' ? 'alert' : 'status'}>
        {status === 'loading' ? <LoaderCircle className="oo-spin" size={20} aria-hidden="true" /> : status === 'ready' ? <Check size={20} aria-hidden="true" /> : <Languages size={20} aria-hidden="true" />}
        <span>{status === 'error' ? t(error) : status === 'loading' ? t('正在加载界面翻译…') : status === 'ready' ? t('界面语言已更新') : t('使用简体中文原文，无需联网。')}</span>
        {status === 'error' && <button type="button" onClick={retry}><RefreshCw size={17} aria-hidden="true" />{t('重试翻译')}</button>}
      </div>
      <div className="oo-language-search">
        <Search size={18} aria-hidden="true" />
        <input type="search" autoComplete="off" placeholder={t('搜索语言')} aria-label={t('搜索语言')} value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" aria-label={t('清空搜索')} onClick={() => setQuery('')}><X size={18} /></button>}
      </div>
      {!filtered.length && <p role="status" className="oo-language-help">{t('没有匹配的语言')}</p>}
      <fieldset className="oo-language-options"><legend>{t('选择界面语言')}</legend>{filtered.map(option => <label key={option.id} className={option.id === language ? 'is-selected' : undefined}>
        <input type="radio" name="oo-ui-language" value={option.id} checked={option.id === language} onChange={() => setLanguage(option.id)} />
        <span lang={option.lang} dir={option.rtl ? 'rtl' : 'ltr'}>{option.label}</span><small>{option.badge}</small>
      </label>)}</fieldset>
      <p className="oo-language-help">{t('其他语言需要联网加载，失败时保留原文。')}</p>
      {language !== 'chinese_simplified' && <button type="button" className="oo-language-reset" onClick={resetLanguage}>{t('恢复简体中文')}</button>}
    </div>
  </section>;
}
