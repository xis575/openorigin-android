import { forumRoutes } from '../lib/forum';
import { useUiText } from '../lib/ui-language';
import OriginIcon from './OriginIcon';

const shortcuts = [
  { label: '精选', icon: 'featured', color: '#2196f3', path: '/?view=list&order=featured' },
  { label: '热议', icon: 'hot', color: '#ffb900', path: '/?view=list&order=hot' },
  { label: '活动', icon: 'events', color: '#ff5249', path: forumRoutes.events },
  { label: '意见箱', icon: 'feedback', color: '#00b9d1', path: forumRoutes.feedback },
  { label: 'AI新闻', icon: 'topics', color: '#7c5cdb', path: '/ai-news' },
] as const;

export default function CommunityShortcuts({ onOpen }: { onOpen: (path: string) => void }) {
  const { t } = useUiText();
  return <nav className="oo-cool-quick-page oo-cool-quick-direct oo-board-shortcuts" aria-label={t('板块快捷入口')}>
    {shortcuts.map(({ label, icon, color, path }) => <button key={label} type="button" onClick={() => onOpen(path)}><span style={{ backgroundColor: color }}><OriginIcon name={icon} size={23} /></span><strong>{t(label)}</strong></button>)}
  </nav>;
}
