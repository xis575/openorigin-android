import { BookOpen, Bot, CircleAlert, CircleHelp, Code2, Gift, Layers3, MessageCircle, Monitor, PencilLine, Server, ShieldCheck, Sparkles, Video, type LucideIcon } from 'lucide-react';
import type { Section } from '../lib/forum';

// Use the same board identity on the shortcut, the directory and the board page.
const boards: Record<number, [LucideIcon, string]> = {
  1: [Bot, 'blue'], 2: [ShieldCheck, 'teal'], 3: [Code2, 'teal'],
  4: [Server, 'indigo'], 5: [Gift, 'rose'], 6: [MessageCircle, 'blue'],
  7: [PencilLine, 'orange'], 8: [Video, 'rose'], 9: [CircleAlert, 'orange'],
  10: [Sparkles, 'indigo'], 11: [Monitor, 'violet'], 12: [CircleHelp, 'violet'],
  13: [BookOpen, 'blue'],
};

export default function SectionIcon({ section }: { section: Section }) {
  const [Icon, tone] = boards[section.id] ?? [Layers3, 'indigo'];
  return <span className="oo-category-icon" data-tone={tone} aria-hidden="true"><Icon size={22} strokeWidth={1.9} /></span>;
}
