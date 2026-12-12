import { useLayoutEffect, useRef, type RefObject } from 'react';
import SectionIcon from './SectionIcon';
import { useUiText } from '../lib/ui-language';
import type { HomeData } from '../lib/forum';

export interface CommunityHighlightsProps { home: HomeData | null; scrollPosition: RefObject<number>; onSection: (id: number) => void }

export default function CommunityHighlights({ home, scrollPosition, onSection }: CommunityHighlightsProps) {
  const { t } = useUiText();
  const strip = useRef<HTMLElement>(null);
  const count = home?.sections.length ?? 0;
  useLayoutEffect(() => {
    const node = strip.current;
    if (!node) return;
    node.scrollLeft = scrollPosition.current;
    return () => { scrollPosition.current = node.scrollLeft; };
  }, [count, scrollPosition]);
  if (!home?.sections.length) return null;
  return <section className="oo-cool-highlights" aria-label={t('板块速览')}>
    <nav ref={strip} className="oo-cool-topics" aria-label={t('社区板块')}>
      {home.sections.map(section => <button key={section.id} type="button" onClick={() => onSection(section.id)}>
        <SectionIcon section={section} /><bdi>{section.name}</bdi>
      </button>)}
    </nav>
  </section>;
}

