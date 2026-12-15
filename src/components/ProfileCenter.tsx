import { useEffect, useState } from 'react';
import { useUiText } from '../lib/ui-language';
import { forumRoutes, type HomeData } from '../lib/forum';
import OriginIcon, { type OriginIconName } from './OriginIcon';
import { ChevronRight, CircleArrowUp, MessageSquareText, PencilLine, UserRound, WalletCards } from 'lucide-react';
import { APP_INFO } from '../lib/app-info';
import './ProfileCenter.css';

export type LoginTarget = string | { profileView: 'following' | 'saved' | 'history' | 'replies' };

export function memberPath(target: LoginTarget, user: NonNullable<HomeData['user']>) {
  if (typeof target === 'string') return target;
  const url = new URL(user.profileUrl, 'https://openorigin.link');
  url.searchParams.set('view', target.profileView);
  return url.pathname + url.search;
}

export interface ProfileCenterProps { user: HomeData['user']; onLogin: (target?: LoginTarget) => void; onOpen: (path: string) => void; appearance: 'light' | 'dark' | 'system'; onAppearance: (mode: 'light' | 'dark' | 'system') => void }

export default function ProfileCenter({ user, onLogin, onOpen, appearance, onAppearance }: ProfileCenterProps) {
  const { t } = useUiText();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => setAvatarFailed(false), [user?.avatar]);
  useEffect(() => { const media = window.matchMedia('(prefers-color-scheme: dark)'); const update = () => setSystemDark(media.matches); media.addEventListener('change', update); return () => media.removeEventListener('change', update); }, []);
  const protectedOpen = (target: LoginTarget) => user ? onOpen(memberPath(target, user)) : onLogin(target);
  const dark = appearance === 'dark' || (appearance === 'system' && systemDark);
  const actions: Array<{ label: string; icon: OriginIconName; action: () => void }> = [
    { label: '我的关注', icon: 'follow', action: () => protectedOpen({ profileView: 'following' }) },
    { label: '我的收藏', icon: 'saved', action: () => protectedOpen({ profileView: 'saved' }) },
    { label: '我的足迹', icon: 'history', action: () => protectedOpen({ profileView: 'history' }) },
    { label: dark ? '日间模式' : '夜间模式', icon: dark ? 'day' : 'night', action: () => onAppearance(dark ? 'light' : 'dark') },
    { label: '签到与成长', icon: 'events', action: () => protectedOpen('/#app-checkin') },
    { label: '我的回复', icon: 'replies', action: () => protectedOpen({ profileView: 'replies' }) },
    { label: '我的衣橱', icon: 'wardrobe', action: () => protectedOpen(forumRoutes.wardrobe) },
    { label: '更多', icon: 'tools', action: () => onOpen('/__openorigin_app__/tools') },
  ];
  return <section className="oo-cool-profile" aria-label={t('个人中心')}>
    <nav className="oo-cool-profile-toolbar" aria-label={t('个人中心工具')}><h1>{t('我的')}</h1><button type="button" aria-label={t('设置')} onClick={() => onOpen('/__openorigin_app__/settings')}><OriginIcon name="settings" size={20} /><span>{t('设置')}</span></button></nav>
    <div className={`oo-cool-login-card oo-profile-overview${user ? ' is-member' : ''}`}>
      {user ? <>
        <button type="button" className="oo-cool-profile-identity" aria-label={`${user.name}，${t('主页与帖子')}`} onClick={() => onOpen(user.profileUrl)}>
          <span className="oo-profile-avatar">{user.avatar && !avatarFailed
            ? <img src={user.avatar} alt="" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
            : <OriginIcon name="profile" size={32} />}</span>
          <strong><bdi className="oo-profile-name" title={user.name}>{user.name}</bdi>{user.level && <small>{t('等级')} {user.level}</small>}</strong>
          <span className="oo-profile-identity-action">{t('主页与帖子')}<OriginIcon name="chevron" size={16} /></span>
        </button>
        <button className="oo-profile-edit" type="button" onClick={() => onOpen('/setup')}><PencilLine size={17} />{t('编辑资料')}</button>
      </> : <>
        <div className="oo-profile-intro">
          <span aria-hidden="true"><UserRound size={28} strokeWidth={1.7} /></span>
          <div><strong>{t('访客模式')}</strong><p>{t('登录后可查看收藏、回复与消息')}</p></div>
        </div>
        <div className="oo-profile-entry">
          <button type="button" className="oo-cool-login-button" onClick={() => onLogin()}>{t('点击登录')}</button>
          <button type="button" onClick={() => onOpen(forumRoutes.register)}>{t('注册账号')}</button>
        </div>
      </>}
    </div>
    <button type="button" className="oo-profile-wallet" onClick={() => onOpen('/account?view=wallet')}>
      <span className="oo-profile-wallet-icon"><WalletCards size={23} /></span>
      <span><strong>{t('O币钱包')}</strong><small>{t('余额、收支明细与获取规则')}</small></span>
      <ChevronRight size={19} />
    </button>
    <div className="oo-cool-profile-grid oo-profile-collection">
      {actions.map(({ label, icon, action }, index) =>
        <button key={index} type="button" onClick={action} aria-pressed={index === 3 ? dark : undefined}>
          <span className="oo-profile-feature-icon" data-icon={icon} aria-hidden="true"><OriginIcon name={icon} size={23} /></span>
          <span>{t(label)}</span>
        </button>)}
      <div className="oo-profile-links">
        <button type="button" onClick={() => onOpen(forumRoutes.feedback)}>
          <MessageSquareText size={20} /><span>{t('社区反馈')}</span><ChevronRight size={18} />
        </button>
        <button type="button" onClick={() => onOpen('/__openorigin_app__/about')}>
          <CircleArrowUp size={20} /><span>{t('版本与更新')}</span><bdi>v{APP_INFO.version}</bdi><ChevronRight size={18} />
        </button>
      </div>
    </div>
  </section>;
}
