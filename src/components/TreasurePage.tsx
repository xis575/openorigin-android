import { useEffect, useMemo, useState } from 'react';
import { useUiText } from '../lib/ui-language';
import { ArrowLeft, ChevronRight, CircleAlert, Download, FileArchive, FileText, FolderOpen, LoaderCircle, LockKeyhole, RefreshCw, Search, X } from 'lucide-react';
import type { TreasureData } from '../lib/forum';
import './TreasurePage.css';

export interface TreasureFilters { query: string; extension: string }
export interface TreasurePageProps {
  data?: TreasureData; loading?: boolean; error?: string;
  onBack: () => void; onRefresh: () => void; onNavigate: (path: string) => void;
  filters?: TreasureFilters; onFiltersChange?: (filters: TreasureFilters) => void;
}

export default function TreasurePage({ data, loading = false, error = '', onBack, onRefresh, onNavigate, filters, onFiltersChange }: TreasurePageProps) {
  const { t } = useUiText();
  const [localFilters, setLocalFilters] = useState<TreasureFilters>({ query: '', extension: '' });
  const { query, extension: format } = filters || localFilters;
  const updateFilters = (next: TreasureFilters) => { if (!filters) setLocalFilters(next); onFiltersChange?.(next); };
  const formats = useMemo(() => Array.from(new Set(data?.items.flatMap(item => item.extension ? [item.extension.toUpperCase()] : []) || [])), [data]);
  useEffect(() => {
    if (!data || !format || formats.includes(format)) return;
    const next = { query, extension: '' };
    if (!filters) setLocalFilters(next);
    onFiltersChange?.(next);
  }, [data, formats, format, query, filters, onFiltersChange]);
  const keyword = query.trim().toLocaleLowerCase();
  const visible = data?.items.filter(item => (!format || item.extension?.toUpperCase() === format) && (!keyword || `${item.name} ${item.topicTitle || ''} ${item.extension || ''}`.toLocaleLowerCase().includes(keyword))) || [];
  const filtered = Boolean(keyword || format);
  const clearFilters = () => updateFilters({ query: '', extension: '' });

  return <section className="oo-treasure-page" aria-label={t('秘籍热门附件')}>
    <header className="oo-treasure-toolbar"><button type="button" aria-label={t('返回')} onClick={onBack}><ArrowLeft size={23} /></button><h1>{t('秘籍')}</h1><button type="button" aria-label={t('刷新秘籍排行')} disabled={loading} onClick={onRefresh}><RefreshCw size={21} className={loading ? 'oo-spin' : ''} /></button></header>
    <div className="oo-treasure-scroll">
      <section className="oo-treasure-intro"><span className="oo-treasure-emblem"><FileArchive size={27} /></span><div><h2>{data?.title || t('热门附件排行')}</h2><p>{data?.periodLabel || t('查看论坛当前提供的热门附件')}</p></div></section>
      <p className="oo-treasure-explainer">{t('进入对应帖子查看附件，下载条件与费用以帖子中的实际说明为准。')}</p>
      {error && <div className="oo-treasure-error" role="alert"><CircleAlert size={19} /><div><p>{error}</p>{data && <small>{t('已保留上次取得的排行内容。')}</small>}</div><button type="button" disabled={loading} onClick={onRefresh}>{t('重试')}</button></div>}
      {data && data.items.length > 0 && <section className="oo-treasure-filters" aria-label={t('筛选热门附件')}>
        <div className="oo-treasure-search"><Search size={19} /><input type="search" aria-label={t('搜索附件或帖子')} placeholder={t('搜索文件名或帖子')} value={query} onChange={event => updateFilters({ query: event.target.value, extension: format })} />{query && <button type="button" aria-label={t('清空附件搜索')} onClick={() => updateFilters({ query: '', extension: format })}><X size={18} /></button>}</div>
        {formats.length > 1 && <div className="oo-treasure-formats" aria-label={t('附件格式')}><button type="button" aria-pressed={!format} onClick={() => updateFilters({ query, extension: '' })}>{t('全部格式')}</button>{formats.map(value => <button type="button" key={value} aria-pressed={format === value} onClick={() => updateFilters({ query, extension: value })}>{value}</button>)}</div>}
        <p className="oo-treasure-result-count" role="status">{filtered ? `${t('找到')} ${visible.length} ${t('项，共')} ${data.items.length} ${t('项')}` : `${t('共')} ${data.items.length} ${t('项热门附件')}`}</p>
      </section>}
      {!data ? <div className="oo-treasure-state" role={loading ? 'status' : undefined}>{loading ? <LoaderCircle size={30} className="oo-spin" /> : <FolderOpen size={34} />}<h2>{loading ? t('正在读取秘籍排行') : t('暂未取得秘籍排行')}</h2><p>{loading ? t('正在获取热门附件…') : t('暂时无法显示热门附件，可以重新读取。')}</p>{!loading && !error && <button className="oo-treasure-action" type="button" onClick={onRefresh}>{t('重新读取')}</button>}</div> : visible.length ? <ol className="oo-treasure-cards" aria-label={t('热门附件排行')}>{visible.map((item, index) => <li key={`${item.topicPath}:${item.name}:${index}`}>
        <article className="oo-treasure-card"><header><span className="oo-treasure-rank" aria-label={item.rank ? `${t('排名第')} ${item.rank}` : t('排名未提供')}>{item.rank || '—'}</span><span className="oo-treasure-file-icon">{item.extension?.toUpperCase() === 'ZIP' ? <FileArchive size={23} /> : <FileText size={23} />}</span><span className="oo-treasure-format">{item.extension || t('附件')}</span></header>
          <h3>{item.name}</h3>{item.topicTitle && <p className="oo-treasure-topic">{t('来自帖子：')}{item.topicTitle}</p>}
          <dl className="oo-treasure-facts"><div><dt><Download size={15} />{t('下载次数')}</dt><dd>{item.downloadLabel || t('未提供')}</dd></div>{item.accessNotice && <div><dt><LockKeyhole size={15} />{t('下载说明')}</dt><dd>{item.accessNotice}</dd></div>}</dl>
          <button type="button" className="oo-treasure-open" aria-label={`${t('查看帖子')}：${item.topicTitle || item.name}`} onClick={() => onNavigate(item.topicPath)}>{t('查看帖子')}<ChevronRight size={18} /></button>
        </article>
      </li>)}</ol> : <div className="oo-treasure-state"><FolderOpen size={34} /><h2>{filtered ? t('没有匹配的附件') : t('暂时没有可展示的附件')}</h2><p>{filtered ? t('换个关键词或格式试试。') : t('稍后刷新，看看有没有感兴趣的文件。')}</p><button type="button" className="oo-treasure-action" disabled={loading && !filtered} onClick={filtered ? clearFilters : onRefresh}>{filtered ? t('清除筛选') : t('刷新排行')}</button></div>}
    </div>
  </section>;
}
