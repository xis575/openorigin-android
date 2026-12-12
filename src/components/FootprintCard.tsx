import { BookOpen, ChevronRight, Clock3, History, Trash2, X } from 'lucide-react';
import { useUiText } from '../lib/ui-language';
import type { FootprintAction, FootprintNode } from '../lib/footprints';
import './FootprintCard.css';

interface Props {
  node: FootprintNode;
  blocked: boolean;
  open: (href: string) => void;
  confirm: (action: FootprintAction, title?: string) => void;
}

export function footprintPrompt(action: FootprintAction, title?: string) {
  if (action.kind === 'clear') return '将清空当前账号的全部浏览足迹，不只是本页。此操作无法撤销。';
  if (action.kind === 'remove') return title ? `从足迹中移除《${title}》？不会删除帖子。` : '移除这条足迹？不会删除帖子。';
  return action.enabled ? '暂停记录之后的浏览足迹？已保存的足迹仍会保留。' : '开启后将记录你浏览过的帖子。';
}

export default function FootprintCard({ node, blocked, open, confirm }: Props) {
  const { t } = useUiText();
  const action = node.kind === 'footprint-entry' ? node.remove : node.action;
  const title = node.kind === 'footprint-entry' ? node.title : undefined;
  const control = action && <button type="button" className={'oo-trail-' + action.kind}
    disabled={blocked || action.disabled} onClick={() => confirm(action, title)}
    aria-label={title ? t(action.label) + '：' + title : t(action.label)}>
    {action.kind === 'toggle' ? <>
      <History size={20} /><span>{t('浏览足迹记录')}<small>{t(action.enabled ? '已开启' : '已暂停')}</small></span>
      <i className={action.enabled ? 'is-on' : undefined} aria-hidden="true" />
    </> : <>{action.kind === 'remove' ? <X size={16} /> : <Trash2 size={16} />}{t(action.label)}</>}
  </button>;
  const reason = action?.reason && <small className="oo-trail-note">{action.reason}</small>;
  if (node.kind === 'footprint-action') return <div className="oo-trail-control">{control}{reason}</div>;
  return <article className="oo-trail">
    <button className="oo-trail-open" type="button" onClick={() => open(node.href)}>
      <strong>{node.title}</strong>
      {node.time && <span><Clock3 size={14} />{node.time}</span>}
      <span className="oo-trail-read"><BookOpen size={16} />{t('阅读帖子')}<ChevronRight size={16} /></span>
    </button>
    {control}{reason}
  </article>;
}
