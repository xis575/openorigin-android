import { SheetHeader } from './SheetHeader';
import { useLayoutEffect, useRef, useState } from 'react';
import PrivacyPanel from './PrivacyPanel';
import { ShieldCheck, ArrowLeft, Bell, BookOpen, CalendarCheck, Check, ChevronRight, CircleHelp, FileArchive, Gift, Info, Languages, Mail, MessageCircle, Monitor, Moon, Newspaper, PencilLine, Settings2, Shirt, Sun, Trophy, UsersRound, WalletCards, X } from 'lucide-react';
import { copyText } from '../lib/native';
import type { HomeData } from '../lib/forum';
import { UI_LANGUAGES, useUiText } from '../lib/ui-language';
import './AppPanels.css';

type Appearance = 'light' | 'dark' | 'system';
interface Props { screen: 'settings' | 'tools'; user: HomeData['user']; appearance: Appearance; onAppearance: (mode: Appearance) => void; onBack: () => void; onNavigate: (path: string) => void }

const tools = [
  { title: 'AI新闻', detail: '新闻归档、分类、搜索与讨论', Icon: Newspaper, path: '/ai-news' },
  { title: '秘籍', detail: '近7天热门附件与本地筛选', Icon: FileArchive, path: '/__openorigin_app__/treasure' },
  { title: 'O币钱包', detail: '余额、收支明细与获取规则', Icon: WalletCards, path: '/account?view=wallet' },
  { title: '发布帖子', detail: '编辑内容、选择板块与附件', Icon: PencilLine, path: '/add' },
  { title: '通知', detail: '论坛回复和互动通知', Icon: Bell, path: '/notice' },
  { title: '私信', detail: '联系人与会话', Icon: Mail, path: '/notice?view=letters' },
  { title: '签到与成长', detail: '签到记录与账号成长', Icon: CalendarCheck, path: '/#app-checkin' },
  { title: '社区活动', detail: '活动介绍、投稿与榜单', Icon: Gift, path: '/events' },
  { title: '风云榜', detail: '月度热帖与 24 小时热议', Icon: Trophy, path: '/?view=ranks' },
  { title: '意见箱', detail: '反馈、讨论和处理进展', Icon: MessageCircle, path: '/#home-feedback' },
  { title: '邀请管理', detail: '查看并管理论坛邀请', Icon: UsersRound, path: '/account?view=invites' },
  { title: '衣橱', detail: '管理头像框与称号', Icon: Shirt, path: '/wardrobe' },
  { title: '账号申诉', detail: '查看申诉要求与案件状态', Icon: CircleHelp, path: '/appeal' },
  { title: '关于社区', detail: '社区介绍与规则', Icon: BookOpen, path: '/about' },
];

export default function AppPanels({ screen, user, appearance, onAppearance, onBack, onNavigate }: Props) {
  const { t, language } = useUiText();
  const [privacy, setPrivacy] = useState(false);
  const privacyButton = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const restoreTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (screen !== 'settings') { setPrivacy(false); restoreTop.current = null; return; }
    if (privacy || restoreTop.current === null) return;
    if (scroll.current) scroll.current.scrollTop = restoreTop.current;
    privacyButton.current?.focus({ preventScroll: true });
    restoreTop.current = null;
  }, [privacy, screen]);
  if (privacy && screen === 'settings') return <PrivacyPanel onBack={() => setPrivacy(false)} />;
  return <section className="oo-app-panel" aria-label={t(screen === 'settings' ? 'App设置' : '社区功能')}>
    <header><button type="button" aria-label={t("返回")} onClick={onBack}><ArrowLeft size={23} /></button><h1>{t(screen === 'settings' ? '设置' : '社区功能')}</h1></header>
    <div ref={scroll} className="oo-app-panel-scroll">{screen === 'settings' ? <>
      <section className="oo-app-setting-card"><h2>{t("外观")}</h2><div className="oo-app-theme-options">{([{ mode: 'light', label: '浅色', Icon: Sun }, { mode: 'dark', label: '深色', Icon: Moon }, { mode: 'system', label: '跟随系统', Icon: Monitor }] as const).map(({ mode, label, Icon }) => <button key={mode} type="button" aria-pressed={appearance === mode} onClick={() => onAppearance(mode)}><Icon size={20} /><span>{t(label)}</span>{appearance === mode && <Check size={16} />}</button>)}</div></section>
      <section className="oo-app-setting-card"><button type="button" className="oo-app-panel-row" onClick={() => onNavigate('/__openorigin_app__/language')}><Languages size={22} /><span><strong>{t("界面语言")}</strong><small>{UI_LANGUAGES.find(item => item.id === language)?.label || '简体中文'}</small></span><ChevronRight size={18} /></button></section>
      <section className="oo-app-setting-card"><h2>{t("账号")}</h2><button type="button" className="oo-app-panel-row" onClick={() => onNavigate(user ? '/account' : '/login')}><Settings2 size={22} /><span><strong>{t(user ? '账号设置' : '登录账号')}</strong><small>{user ? user.name : t('使用论坛原有账号或 GitHub')}</small></span><ChevronRight size={18} /></button></section>
      <section className="oo-app-setting-card">
        <button ref={privacyButton} type="button" className="oo-app-panel-row" onClick={() => {
          restoreTop.current = scroll.current?.scrollTop ?? 0;
          setPrivacy(true);
        }}>
          <ShieldCheck size={22} aria-hidden="true" />
          <span><strong>{t('数据与隐私')}</strong><small>{t('帖子已读记录与数据使用说明')}</small></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </section>
      <section className="oo-app-setting-card"><button type="button" className="oo-app-panel-row" onClick={() => onNavigate('/__openorigin_app__/about')}><Info size={22} /><span><strong>{t("关于 App")}</strong><small>{t("应用版本、检查更新与开源仓库")}</small></span><ChevronRight size={18} /></button><button type="button" className="oo-app-panel-row" onClick={() => onNavigate('/about')}><BookOpen size={22} /><span><strong>{t("关于社区")}</strong><small>{t("社区说明与使用规则")}</small></span><ChevronRight size={18} /></button></section>
    </> : <div className="oo-app-tools">{tools.map(({ title, detail, Icon, path }) => <button key={path} type="button" className="oo-app-panel-row" onClick={() => onNavigate(path)}><Icon size={23} /><span><strong>{t(title)}</strong><small>{t(detail)}</small></span><ChevronRight size={18} /></button>)}</div>}</div>
  </section>;
}

export function ContentLinkSheet({ ref, url, onClose }: { ref?: React.Ref<HTMLDivElement>; url: string; onClose: () => void }) {
  const { t } = useUiText();
  return <div ref={ref} className="oo-link-sheet" role="dialog" aria-modal="true" aria-label={t("内容链接")}><button type="button" className="oo-link-shade" aria-label={t("关闭链接")} onClick={onClose} /><section><SheetHeader onDismiss={onClose}><h2>{t("内容链接")}</h2><button type="button" aria-label={t("关闭")} onClick={onClose}><X size={21} /></button></SheetHeader><p>{t("帖子中引用的站外内容")}</p><textarea aria-label={t("链接地址")} readOnly value={url} onFocus={event => event.currentTarget.select()} /><button type="button" className="oo-link-copy" onClick={() => void copyText(url)}>{t("复制链接")}</button></section></div>;
}
