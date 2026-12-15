import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpenCheck, ChevronDown, Globe2, Languages, RefreshCw, Trash2 } from 'lucide-react';
import { APP_INFO } from '../lib/app-info';
import { useReadSummary } from '../lib/visited';
import { useUiText } from '../lib/ui-language';
import './PrivacyPanel.css';

const policies = [
  { Icon: Globe2, title: '账号与社区互动', body: [
    '登录和互动请求会发往 openorigin.link。登录后，论坛会收到前台活跃状态和正在阅读的帖子编号，用于在线和阅读进度结算。',
    '通知、站务消息和私信会在前台阅读时自动同步已读状态。私信只同步当前会话中实际可见的消息。',
    '头像在本机裁剪，点击上传后才发送。复制 UID 会使用系统剪贴板，保存账号卡会在你选择的位置生成文件。',
  ] },
  { Icon: Languages, title: '外观和语言', body: [
    '外观和语言偏好保存在本机。选择需要翻译的界面语言时，应用会将固定界面文案发送到 Microsoft 翻译服务，不会附上帖子、私信或输入内容。',
  ] },
];

const releaseUpdates = [
  '可在「设置 → 关于 App」分别开关前台自动检查和「新版本通知」。新版本通知默认关闭。',
  '开启通知后，Android 会在联网时约每 12 小时检查一次 GitHub 正式发布信息，实际时间可能延后。',
  '系统通知仅作提醒。点击会打开「关于 App」，不会自动下载或安装。',
  '点击下载后，安装包会暂存到应用私有缓存，安装由 Android 系统确认。',
];
const previewUpdates = ['预览版不自动检查正式版本，也不发送新版本通知。'];

type Action = { owner: () => boolean; phase: 'confirm' | 'done' | 'failed' };

export default function PrivacyPanel({ onBack }: { onBack: () => void }) {
  const { t } = useUiText();
  const history = useReadSummary();
  const updates = {
    Icon: RefreshCw,
    title: '检查更新',
    body: [
      '检查版本会访问 GitHub 的公开发布信息，不需要论坛或 GitHub 账号，也不会携带论坛登录凭据。',
      ...(APP_INFO.packageId === 'link.openorigin.app' ? releaseUpdates : previewUpdates),
    ],
  };
  const [action, setAction] = useState<Action>();
  const phase = action?.owner === history?.clear ? action?.phase : undefined;
  const canClear = history && (history.count > 0 || history.status !== 'ready');
  const root = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const result = useRef<HTMLParagraphElement>(null);

  function dismiss() {
    if (phase === 'confirm') setAction(undefined);
    else onBack();
  }

  useLayoutEffect(() => {
    const eventBack = (event: Event) => {
      if (root.current?.closest('[inert], [hidden], [aria-hidden="true"]') || document.querySelector('.oo-link-sheet')) return;
      (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true;
      event.preventDefault();
      event.stopImmediatePropagation();
      dismiss();
    };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') eventBack(e); };
    window.addEventListener('openorigin:back', eventBack, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('openorigin:back', eventBack, true);
      window.removeEventListener('keydown', escape, true);
    };
  });

  useLayoutEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  const wasConfirm = useRef(false);
  useLayoutEffect(() => {
    if (phase === 'confirm') cancel.current?.focus();
    else if (wasConfirm.current) (phase ? result.current : clear.current || title.current)?.focus();
    wasConfirm.current = phase === 'confirm';
  }, [phase]);

  const owner = history?.guest ? '当前访客' : '当前账号';
  return <section ref={root} className="oo-app-panel oo-privacy" aria-label={t('数据与隐私')}>
    <header>
      <button type="button" aria-label={t('返回')} onClick={dismiss}><ArrowLeft size={23} /></button>
      <h1 ref={title} tabIndex={-1}>{t('数据与隐私')}</h1>
    </header>
    <div className="oo-app-panel-scroll">
      <section className="oo-app-setting-card oo-read-manager">
        <h2><BookOpenCheck size={21} aria-hidden="true" />{t('本机帖子已读记录')}</h2>
        {history ? <>
          <div className="oo-read-count"><span>{t(owner)}</span><strong>{history.count.toLocaleString()}</strong></div>
          <p>{t('每个账号与访客分别保存最近 600 个已读帖子编号，不含标题和正文。')}</p>
          {history.status !== 'ready' && <p className="oo-read-warning" role="status">{t(history.status === 'corrupt'
            ? '部分记录无法读取，可清除后重新记录。' : '本机存储受限，数量仅反映当前可读取的记录。')}</p>}
          {phase === 'confirm' ? <div className="oo-read-confirm" role="group" aria-label={t('清除帖子已读记录')}>
            <strong>{t(history.guest ? '清除本机的访客已读记录？' : '清除当前账号在本机的已读记录？')}</strong>
            <p>{t('仅移除本机的帖子已读标记，无法撤销。不会更改其他身份的记录、论坛足迹或消息已读状态。')}</p>
            <div>
              <button type="button" ref={cancel} onClick={() => setAction(undefined)}>{t('取消')}</button>
              <button type="button" onClick={() => {
                if (action?.owner !== history.clear) return;
                setAction({ owner: history.clear, phase: history.clear() ? 'done' : 'failed' });
              }}>{t('确认清除')}</button>
            </div>
          </div> : <>
            {phase === 'failed' && <p ref={result} tabIndex={-1} role="alert" className="oo-read-warning">{t('未能确认清除，请检查本机存储后重试。')}</p>}
            {phase === 'done' && !canClear && <p ref={result} tabIndex={-1} role="status">{t('已清除本机帖子已读记录。')}</p>}
            {canClear && <button type="button" ref={clear} onClick={() => setAction({ owner: history.clear, phase: 'confirm' })}>
              <Trash2 size={17} aria-hidden="true" />{t('清除帖子已读记录')}
            </button>}
          </>}
        </> : <p role="status">{t('暂未确认当前身份，无法管理已读记录。')}</p>}
      </section>
      <section className="oo-app-setting-card oo-privacy-details">
        <h2>{t('数据使用说明')}</h2>
        {[...policies, updates].map(({ title: heading, Icon, body }) => <details key={heading}>
          <summary><Icon size={20} aria-hidden="true" /><span>{t(heading)}</span><ChevronDown size={18} aria-hidden="true" /></summary>
          {body.map(line => <p key={line}>{t(line)}</p>)}
        </details>)}
      </section>
    </div>
  </section>;
}
