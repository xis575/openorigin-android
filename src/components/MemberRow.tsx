import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { AppPageNode } from '../lib/app-page';
import { ForumAvatar } from './ForumTopicCard';
import './MemberRow.css';

export default function MemberRow({ member, open, children }: {
  member: Extract<AppPageNode, { kind: 'member-row' }>; open: (href: string) => void; children: ReactNode;
}) {
  return <article className="oo-member-row" data-page-anchor={member.anchor}>
    <button type="button" onClick={() => open(member.href)}>
      <ForumAvatar name={member.name} src={member.avatar} />
      <span className="oo-member-copy">
        <span><strong><bdi>{member.name}</bdi></strong>
          {member.badges.map((label, index) => <small key={index}>{label}</small>)}</span>
        {member.bio && <span>{member.bio}</span>}
        {member.time && <span className="oo-member-time">{member.time}</span>}
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
    {children}
  </article>;
}
