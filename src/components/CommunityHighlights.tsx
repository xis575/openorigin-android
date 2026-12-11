import { Bot, Code2, Layers3, Monitor } from 'lucide-react';
import { useUiText } from '../lib/ui-language';
import type { HomeData } from '../lib/forum';

export interface CommunityHighlightsProps { home: HomeData | null; onSection: (id: number) => void }

export default function CommunityHighlights({ home, onSection }: CommunityHighlightsProps) {
  const { t } = useUiText();
  return <section className="oo-cool-highlights" aria-label={t('板块速览')}>
    {home && home.sections.length > 0 && <nav className="oo-cool-topics" aria-label={t('社区板块')}>{home.sections.map((section) => <button key={section.id} type="button" onClick={() => onSection(section.id)}><span>{section.id === 1 ? <Bot size={16} /> : section.id === 11 ? <Monitor size={16} /> : section.id === 3 ? <Code2 size={16} /> : <Layers3 size={15} />}</span>{section.name}</button>)}</nav>}
  </section>;
}

