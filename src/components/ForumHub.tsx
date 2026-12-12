import {
  AtSign, Bell, BellRing, BookOpen, ChevronRight, Heart, Home, Inbox, Mail, Medal, MessageSquare,
  Settings2, ShieldCheck, Sparkles, UserPlus, UserRound, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import type { AppNavigationItem } from '../lib/app-page';
import { FORUM_ORIGIN } from '../lib/native';
import { useUiText } from '../lib/ui-language';

const shortcuts: [RegExp, LucideIcon, string][] = [
  [/偏好|设置|管理/, Settings2, 'slate'],
  [/个人主页|个人中心|资料/, UserRound, 'violet'],
  [/成长|经验|签到/, Medal, 'amber'],
  [/钱包|O币|余额/, Wallet, 'green'],
  [/邀请/, UserPlus, 'blue'],
  [/申诉|处置|站务/, ShieldCheck, 'green'],
  [/提及|回复/, AtSign, 'violet'],
  [/喜欢|点赞/, Heart, 'rose'],
  [/作者|关注|动态/, Users, 'blue'],
  [/系统/, BellRing, 'amber'],
  [/私信|会话/, Mail, 'blue'],
  [/未读/, MessageSquare, 'blue'],
  [/通知|提醒/, Bell, 'blue'],
  [/收藏|阅读/, BookOpen, 'amber'],
  [/^O站$|首页/, Home, 'blue'],
];

export function ShortcutIcon({ label }: { label: string }) {
  const match = shortcuts.find(([pattern]) => pattern.test(label));
  const Icon = match?.[1] ?? Sparkles;
  return <span className="oo-hub-icon" data-tone={match?.[2] ?? 'blue'} aria-hidden="true"><Icon size={19} strokeWidth={2.1} /></span>;
}

interface HubProps {
  variant: 'account' | 'notice' | 'filters';
  items: AppNavigationItem[];
  label: string;
  path: string;
  onNavigate: (path: string) => void;
}

function target(href: string) {
  const url = new URL(href, FORUM_ORIGIN);
  url.searchParams.sort();
  return url.href;
}

export default function ForumHub({ variant, items, label, path, onNavigate }: HubProps) {
  const { t } = useUiText();
  const here = target(path);
  return <nav className={`oo-forum-navigation is-${variant} oo-hub`} aria-label={t(label)}>
    <div>{items.map((item, index) => {
      const { href, current, value } = item;
      const content = <>
        {variant === 'filters'
          ? (item.label === '全部' ? <Inbox size={16} aria-hidden="true" /> : <Mail size={16} aria-hidden="true" />)
          : <ShortcutIcon label={item.label} />}
        <span className="oo-hub-label">{t(item.label)}</span>
        {value !== undefined && <bdi className="oo-hub-value">{value}</bdi>}
        {variant === 'notice' && value === undefined && <ChevronRight size={15} aria-hidden="true" />}
      </>;
      const props = { className: 'oo-hub-item' + (current ? ' is-current' : ''), 'aria-current': current ? 'page' as const : undefined };
      if (!href || (current && target(href) === here)) return <span key={index} {...props}>{content}</span>;
      return <button key={index} type="button" {...props} disabled={item.disabled} onClick={() => onNavigate(href)}>{content}</button>;
    })}</div>
  </nav>;
}
