import { useEffect, useState } from 'react';
import { forumRoutes, type HomeData } from '../lib/forum';
import OriginIcon, { type OriginIconName } from './OriginIcon';
import { ChevronRight, WalletCards } from 'lucide-react';

export interface ProfileCenterProps { user: HomeData['user']; onLogin: () => void; onOpen: (path: string) => void; appearance: 'light' | 'dark' | 'system'; onAppearance: (mode: 'light' | 'dark' | 'system') => void }

export default function ProfileCenter({ user, onLogin, onOpen, appearance, onAppearance }: ProfileCenterProps) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => setAvatarFailed(false), [user?.avatar]);
  useEffect(() => { const media = window.matchMedia('(prefers-color-scheme: dark)'); const update = () => setSystemDark(media.matches); media.addEventListener('change', update); return () => media.removeEventListener('change', update); }, []);
  const protectedOpen = (path: string) => user ? onOpen(path) : onLogin();
  const profileView = (view?: string) => { if (!user) { onLogin(); return; } const url = new URL(user.profileUrl, 'https://openorigin.link'); if (view) url.searchParams.set('view', view); onOpen(url.pathname + url.search); };
  const dark = appearance === 'dark' || (appearance === 'system' && systemDark);
  const actions: Array<{ label: string; icon: OriginIconName; action: () => void }> = [
    { label: '我的关注', icon: 'follow', action: () => profileView('following') },
    { label: '我的收藏', icon: 'saved', action: () => profileView('saved') },
    { label: '我的足迹', icon: 'history', action: () => profileView('history') },
    { label: dark ? '日间模式' : '夜间模式', icon: dark ? 'day' : 'night', action: () => onAppearance(dark ? 'light' : 'dark') },
    { label: '我的帖子', icon: 'topics', action: () => profileView() },
    { label: '我的回复', icon: 'replies', action: () => profileView('replies') },
    { label: '我的衣橱', icon: 'wardrobe', action: () => protectedOpen(forumRoutes.wardrobe) },
    { label: '更多', icon: 'tools', action: () => onOpen('/__openorigin_app__/tools') },
  ];
  return <section className="oo-cool-profile" aria-label="个人中心">
    <nav className="oo-cool-profile-toolbar" aria-label="个人中心工具"><button type="button" aria-label="设置" onClick={() => onOpen('/__openorigin_app__/settings')}><OriginIcon name="settings" size={23} /></button></nav>
    <div className={`oo-cool-login-card${user ? ' is-member' : ''}`}>{user ? <button type="button" className="oo-cool-profile-identity" onClick={() => onOpen(user.profileUrl)}><span>{user.avatar && !avatarFailed ? <img src={user.avatar} alt="" onError={() => setAvatarFailed(true)} /> : <OriginIcon name="profile" size={32} />}</span><strong>{user.name}{user.level && <small>{user.level}</small>}</strong><OriginIcon name="chevron" size={21} /></button> : <><button type="button" className="oo-cool-login-button" onClick={onLogin}>点击登录</button><p>登录注册解锁更多精彩内容</p></>}</div>
    <button type="button" className="oo-profile-wallet" onClick={() => onOpen('/account?view=wallet')}><span className="oo-profile-wallet-icon"><WalletCards size={24} /></span><span><strong>O币钱包</strong><small>余额、收支明细与获取规则</small></span><ChevronRight size={19} /></button>
    <div className="oo-cool-profile-grid">{actions.map(({ label, icon, action }, index) => <button key={index} type="button" onClick={action} aria-pressed={index === 3 ? dark : undefined}><span className="oo-profile-feature-icon" aria-hidden="true"><OriginIcon name={icon} size={24} /></span><span>{label}</span></button>)}</div>
  </section>;
}

