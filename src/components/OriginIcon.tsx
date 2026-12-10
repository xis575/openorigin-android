import type { ReactNode } from 'react';

export type OriginIconName = 'home' | 'boards' | 'messages' | 'profile' | 'compose' | 'follow' | 'saved' | 'history' | 'night' | 'day' | 'topics' | 'replies' | 'wardrobe' | 'tools' | 'settings' | 'chevron' | 'featured' | 'hot' | 'events' | 'feedback';

// Project-authored geometry. Shared proportions keep navigation and account actions consistent.
const drawings: Record<OriginIconName, ReactNode> = {
  home: <><path d="m4 9 8-5.5L20 9v9.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" /><path d="M8.5 12h7M8.5 16h4" /></>,
  boards: <><rect x="3.5" y="3.5" width="6.5" height="7" rx="1.8" /><rect x="14" y="3.5" width="6.5" height="4" rx="1.8" /><rect x="3.5" y="14.5" width="6.5" height="6" rx="1.8" /><rect x="14" y="11.5" width="6.5" height="9" rx="1.8" /></>,
  messages: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M3.5 13h4l2 3h5l2-3h4M8 8h8M9.5 10.5h5" /></>,
  profile: <><rect x="4" y="3.5" width="16" height="17" rx="4" /><circle cx="12" cy="9" r="2.5" /><path d="M8 17v-.75a4 4 0 0 1 8 0V17" /></>,
  compose: <><path d="M10 4.5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V14" /><path d="m11 13 1-4L18.5 2.5 22 6l-6.5 6.5-4 1ZM16.5 4.5 20 8M8 16.5h6" /></>,
  follow: <><circle cx="8" cy="8" r="2.75" /><circle cx="16.5" cy="9.5" r="2.25" /><path d="M3.5 19v-1.25a4.5 4.5 0 0 1 9 0V19M15.5 14.5a3.75 3.75 0 0 1 5 3.5v1M11.5 4.5l2.25-1M13.75 3.5l2.25 1" /></>,
  saved: <><path d="M3.5 8V6.5a2 2 0 0 1 2-2h4L12 7h6.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V8Z" /><path d="m12 10 1.1 2.25 2.5.35-1.8 1.75.4 2.5-2.2-1.2-2.2 1.2.4-2.5-1.8-1.75 2.5-.35Z" /></>,
  history: <><path d="M4.25 10A8 8 0 1 1 6.5 18.5M3.5 5.5v5h5" /><path d="M12 7.5v5l3 2" /></>,
  night: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none" /></>,
  day: <><path d="M3.5 17h17M7 17v-1a5 5 0 0 1 10 0v1M12 4v2M4.75 8.25l1.5 1.5M19.25 8.25l-1.5 1.5M4 13H2.5M21.5 13H20" /></>,
  topics: <><path d="M6 3.5h8l4.5 4.75V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5Z" /><path d="M14 3.5V8h4.5M8 12h7M8 15.5h7M8 19h3" /></>,
  replies: <><path d="M15.5 14H10L5.5 17v-3H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10.5a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2Z" /><path d="M8.5 18h5.75L19 21v-3a2 2 0 0 0 2-2V9.5M7 8h6.5M7 11h3.5" /></>,
  wardrobe: <><path d="M4 9V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h3M16 20h3a1 1 0 0 0 1-1v-4" /><circle cx="12" cy="10" r="2.5" /><path d="M8 17a4 4 0 0 1 8 0M10 3.5l2-2 2 2" /></>,
  tools: <><rect x="3.5" y="3.5" width="6" height="6" rx="1.6" /><path d="m16.5 3 4.5 4.5-4.5 4.5L12 7.5Z" /><rect x="3.5" y="14.5" width="6" height="6" rx="1.6" /><rect x="14.5" y="15" width="6" height="5.5" rx="1.6" /></>,
  settings: <><rect x="4" y="3" width="16" height="18" rx="4" /><path d="M8 8h1M12 8h4M8 16h4M15 16h1" /><circle cx="10.5" cy="8" r="1.5" /><circle cx="13.5" cy="16" r="1.5" /></>,
  chevron: <path d="m9 6 6 6-6 6" />,
  featured: <><path d="m8 4.5-4.5 6.25L12 20l8.5-9.25L16 4.5Z" /><path d="M3.5 10.75h17M8 4.5 12 20l4-15.5" /></>,
  hot: <><path d="M13.25 3.5c.75 3.75-2.75 4.5-2.75 7.25C8.75 10 8.25 8.5 8.25 7.5c-2.5 2.5-3.75 4.75-3.75 7.25a7.5 7.5 0 0 0 15 0c0-4-2.75-7.75-6.25-11.25Z" /><path d="M12 13c-1.6 1.5-2.5 2.75-2.5 4a2.5 2.5 0 0 0 5 0c0-1.25-.9-2.5-2.5-4Z" /></>,
  events: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16m-8 2.5 2 2-2 2-2-2Z" /></>,
  feedback: <><path d="M8 10.5v-6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6M10.5 6.5h3M10.5 8.5h3" /><path d="M5 10.5h14l1.5 3v6a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-6ZM3.5 13.5h17M8.5 17h7" /></>,
};

export default function OriginIcon({ name, size = 24, className }: { name: OriginIconName; size?: number; className?: string }) {
  return <svg className={className} data-origin-icon={name} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{drawings[name]}</svg>;
}
