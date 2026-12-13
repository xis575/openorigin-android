import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleAlert, Copy, Download, FileCheck2, GitBranch, Info, LoaderCircle, PackageCheck, RefreshCw, Share2, ShieldCheck, X } from 'lucide-react';
import OriginIcon from './OriginIcon';
import { APP_INFO } from '../lib/app-info';
import { useUiText } from '../lib/ui-language';
import { checkForAppUpdate, type AppUpdateResult } from '../lib/app-update';
import type { AutoUpdate } from '../lib/use-auto-update';
import { copyText } from '../lib/native';
import appLicense from '../../LICENSE?raw';
import konstaLicense from '../../licenses/konsta-LICENSE.txt?raw';
import reactLicense from '../../licenses/react-LICENSE.txt?raw';
import reactDomLicense from '../../licenses/react-dom-LICENSE.txt?raw';
import tailwindLicense from '../../licenses/tailwindcss-LICENSE.txt?raw';
import lucideLicense from '../../licenses/lucide-react-LICENSE.txt?raw';
import dompurifyLicense from '../../licenses/dompurify-LICENSE?raw';
import dompurifyMplLicense from '../../licenses/dompurify-LICENSE-MPL?raw';
import viteLicense from '../../licenses/vite-LICENSE.txt?raw';
import typescriptLicense from '../../licenses/typescript-LICENSE.txt?raw';
import vitestLicense from '../../licenses/vitest-LICENSE.txt?raw';
import apksigLicense from '../../licenses/apksig-LICENSE.txt?raw';
import './AboutApp.css';

type UpdateCheck = AppUpdateResult;
type UpdateState = 'idle' | 'downloading' | 'ready' | 'permission_required' | 'installing' | 'cancelled' | 'error';
interface NativeUpdate { state: UpdateState; downloadedBytes?: number; totalBytes?: number; message?: string; currentVersion?: string; currentVersionCode?: number }
interface NativeUpdateMethods { downloadAppUpdate?: (url: string, sha256: string, size: number) => void; cancelAppUpdate?: () => void; installAppUpdate?: () => void; getAppUpdateState?: () => string }
type UpdateBridge = NonNullable<Window['OpenOriginAndroid']> & NativeUpdateMethods;
const states: UpdateState[] = ['idle', 'downloading', 'ready', 'permission_required', 'installing', 'cancelled', 'error'];
const thirdParty = [
  { name: 'Konsta UI', license: 'MIT', text: konstaLicense },
  { name: 'React', license: 'MIT', text: reactLicense },
  { name: 'React DOM', license: 'MIT', text: reactDomLicense },
  { name: 'Tailwind CSS', license: 'MIT', text: tailwindLicense },
  { name: 'Lucide', license: 'ISC / MIT（Feather 部分）', text: lucideLicense },
  { name: 'DOMPurify', license: 'Apache-2.0 / MPL-2.0', text: dompurifyLicense + '\n\n' + dompurifyMplLicense },
  { name: 'Vite', license: 'MIT', text: viteLicense },
  { name: 'TypeScript', license: 'Apache-2.0', text: typescriptLicense },
  { name: 'Vitest', license: 'MIT', text: vitestLicense },
  { name: 'Android apksig', license: 'Apache-2.0', text: apksigLicense },
];

function parseNativeUpdate(value: unknown): NativeUpdate | null {
  try {
    const raw: unknown = typeof value === 'string' && value.length <= 20_000 ? JSON.parse(value) : value;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const candidate = raw as Record<string, unknown>;
    if (!states.includes(candidate.state as UpdateState)) return null;
    const result: NativeUpdate = { state: candidate.state as UpdateState };
    for (const field of ['downloadedBytes', 'totalBytes', 'currentVersionCode'] as const) if (typeof candidate[field] === 'number' && Number.isSafeInteger(candidate[field]) && candidate[field] >= 0) result[field] = candidate[field];
    if (typeof candidate.message === 'string') result.message = candidate.message.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 600);
    if (typeof candidate.currentVersion === 'string' && candidate.currentVersion.length <= 80 && /^[0-9v][0-9A-Za-z.+_-]*$/.test(candidate.currentVersion)) result.currentVersion = candidate.currentVersion;
    return result;
  } catch { return null; }
}
function bytes(value: number) { if (value < 1024) return `${value} B`; if (value < 1048576) return `${(value / 1024).toFixed(1)} KiB`; if (value < 1073741824) return `${(value / 1048576).toFixed(1)} MiB`; return `${(value / 1073741824).toFixed(2)} GiB`; }
function date(value: string | undefined) { if (!value) return ''; const parsed = new Date(value); return Number.isNaN(parsed.valueOf()) ? '' : parsed.toLocaleDateString('zh-CN'); }

export function UpdateNotice({ version, onOpen, onDismiss }: { version: string; onOpen: () => void; onDismiss: () => void }) {
  const { t } = useUiText();
  return <aside className="oo-update-notice" aria-label={t('应用更新')}>
    <button type="button" onClick={onOpen}><PackageCheck size={19} /><span>{t('发现新版本')} <bdi>{version}</bdi></span><strong>{t('查看更新')}</strong></button>
    <button type="button" aria-label={t('关闭本次提醒')} onClick={onDismiss}><X size={18} /></button>
  </aside>;
}

export default function AboutApp({ onBack, automatic }: { onBack: () => void; automatic?: AutoUpdate }) {
  const { t } = useUiText();
  const [check, setCheck] = useState<UpdateCheck | null>(() => automatic?.latest?.result ?? null);
  const [checkedAt, setCheckedAt] = useState(automatic?.latest?.checkedAt ?? '');
  const checkedInstall = useRef(automatic?.latest?.installed ?? '');
  const invalidate = automatic?.invalidate;
  const [checking, setChecking] = useState(false);
  const [nativeState, setNativeState] = useState<NativeUpdate>({ state: 'idle' });
  const [error, setError] = useState('');
  const [command, setCommand] = useState<'download' | 'cancel' | 'install' | null>(null);
  const [note, setNote] = useState('');
  const [sharing, setSharing] = useState(false);
  const mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const nativeRef = useRef(nativeState); nativeRef.current = nativeState;
  const commandRef = useRef(command); commandRef.current = command;
  const commandTimer = useRef<number | undefined>(undefined);
  const bridge = window.OpenOriginAndroid as UpdateBridge | undefined;
  const isAndroidUpdater = Boolean(bridge?.downloadAppUpdate && bridge?.getAppUpdateState);
  const canShare = Boolean(bridge?.share || navigator.share);

  const adopt = useCallback((next: NativeUpdate) => {
    if (!mounted.current) return;
    if (next.currentVersion && checkedInstall.current && next.currentVersion.replace(/^v/, '') !== checkedInstall.current.replace(/^v/, '')) {
      invalidate?.(); checkedInstall.current = ''; setCheck(null); setCheckedAt('');
    }
    setNativeState(previous => ({
      ...next,
      currentVersion: next.currentVersion ?? previous.currentVersion,
      currentVersionCode: next.currentVersionCode ?? previous.currentVersionCode,
      ...(next.state === 'downloading' && previous.state === 'downloading' ? { downloadedBytes: next.downloadedBytes ?? previous.downloadedBytes, totalBytes: next.totalBytes ?? previous.totalBytes } : {}),
    }));
    const pending = commandRef.current;
    if (pending === 'download' && next.state !== 'idle' || pending === 'cancel' && next.state !== 'downloading' || pending === 'install' && ['ready', 'permission_required', 'installing', 'error'].includes(next.state)) {
      window.clearTimeout(commandTimer.current); setCommand(null); commandRef.current = null; setNote('');
    }
  }, [invalidate]);
  const readNative = useCallback(() => {
    try { const raw = (window.OpenOriginAndroid as UpdateBridge | undefined)?.getAppUpdateState?.(); const next = parseNativeUpdate(raw); if (next) adopt(next); }
    catch { if (mounted.current) setError('暂时无法读取更新状态，请稍后再试。'); }
  }, [adopt]);

  useEffect(() => {
    mounted.current = true;
    const update = (event: Event) => { const next = parseNativeUpdate((event as CustomEvent<unknown>).detail); if (next) adopt(next); };
    window.addEventListener('openorigin:update', update); window.addEventListener('openorigin:resume', readNative);
    readNative();
    return () => { mounted.current = false; controller.current?.abort(); window.clearTimeout(commandTimer.current); window.removeEventListener('openorigin:update', update); window.removeEventListener('openorigin:resume', readNative); };
  }, [adopt, readNative]);

  async function checkVersion() {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current; setChecking(true); setError(''); setNote('');
    const checkedVersion = nativeRef.current.currentVersion || APP_INFO.version;
    try {
      const result = await checkForAppUpdate(current.signal);
      if (!mounted.current || current.signal.aborted) return;
      const timestamp = new Date().toLocaleString('zh-CN');
      automatic?.manual({ result, installed: checkedVersion, checkedAt: timestamp });
      checkedInstall.current = checkedVersion;
      setCheck(result); setCheckedAt(timestamp);
    } catch (failure) { if (mounted.current && !current.signal.aborted) setError(failure instanceof Error ? failure.message : '暂时无法检查更新，请稍后重试。'); }
    finally { if (controller.current === current) controller.current = null; if (mounted.current && !current.signal.aborted) setChecking(false); }
  }
  function nativeCommand(kind: 'download' | 'cancel' | 'install') {
    if (commandRef.current) return;
    const updater = window.OpenOriginAndroid as UpdateBridge | undefined;
    if (kind === 'download' && (!updater?.downloadAppUpdate || !check?.release || check.status !== 'update') || kind === 'cancel' && !updater?.cancelAppUpdate || kind === 'install' && !updater?.installAppUpdate) { setError('请在支持在线更新的安卓 App 中执行此操作。'); return; }
    setError(''); setCommand(kind); commandRef.current = kind;
    setNote(kind === 'download' ? '正在请求下载，等待安卓确认…' : kind === 'cancel' ? '正在请求取消，等待安卓确认…' : '正在请求安装，等待安卓确认…');
    window.clearTimeout(commandTimer.current);
    commandTimer.current = window.setTimeout(() => {
      if (!mounted.current) return;
      readNative();
      if (commandRef.current) { commandRef.current = null; setCommand(null); setNote('尚未收到操作确认，请读取最新状态后再决定是否重试。'); }
    }, 10_000);
    try {
      if (kind === 'download') updater!.downloadAppUpdate!(check!.release!.asset.url, check!.release!.asset.sha256 || '', check!.release!.asset.size);
      else if (kind === 'cancel') updater!.cancelAppUpdate!();
      else updater!.installAppUpdate!();
    } catch (failure) { window.clearTimeout(commandTimer.current); commandRef.current = null; setCommand(null); setNote(''); setError(failure instanceof Error ? failure.message : '安卓未能执行本次操作，请重试。'); }
  }
  async function shareRepository() {
    if (sharing || !canShare) return;
    setSharing(true); setError('');
    try { if (bridge?.share) bridge.share(`${APP_INFO.name} 开源仓库`, APP_INFO.repositoryUrl); else await navigator.share({ title: `${APP_INFO.name} 开源仓库`, url: APP_INFO.repositoryUrl }); }
    catch (failure) { if (!(failure instanceof DOMException && failure.name === 'AbortError')) setError('系统分享暂不可用，可以复制仓库地址。'); }
    finally { if (mounted.current) setSharing(false); }
  }

  const downloading = nativeState.state === 'downloading';
  const prepared = ['ready', 'permission_required'].includes(nativeState.state);
  const working = downloading || nativeState.state === 'installing' || Boolean(command);
  const total = nativeState.totalBytes && nativeState.totalBytes > 0 ? nativeState.totalBytes : undefined;
  const loaded = total ? Math.min(total, nativeState.downloadedBytes || 0) : nativeState.downloadedBytes || 0;
  const percent = prepared ? 100 : total ? Math.min(99, Math.floor(loaded / total * 100)) : undefined;
  const release = check?.release;
  const currentVersion = nativeState.currentVersion || APP_INFO.version;
  const versionCode = nativeState.currentVersionCode;
  const versionMismatch = Boolean(nativeState.currentVersion && currentVersion.replace(/^v/, '') !== APP_INFO.version);
  const versionDetails = `${APP_INFO.name}\n${t('安装版本')}：${currentVersion}${versionCode ? `（${t('构建')} ${versionCode}）` : ''}\n${t('界面版本')}：${APP_INFO.version}\n${t('包名')}：${APP_INFO.packageId}`;

  return <section className="oo-about-app" aria-label={t("关于 App")}>
    <header className="oo-about-toolbar"><button type="button" aria-label={t("返回")} onClick={onBack}><ArrowLeft size={23} /></button><h1>{t("关于 App")}</h1></header>
    <main className="oo-about-scroll">
      <div className="oo-about-brand"><span className="oo-about-mark"><OriginIcon name="home" size={34} /></span><h2>{APP_INFO.name}</h2><p>{t("版本")} {currentVersion.replace(/^v/, '')}{versionCode ? ` · ${t('构建')} ${versionCode}` : ''}</p><small>{APP_INFO.packageId}</small><button type="button" className="oo-about-inline" onClick={() => void copyText(versionDetails)}><Copy size={15} />{t("复制版本信息")}</button></div>
      {versionMismatch && <div className="oo-about-error" role="alert"><CircleAlert size={17} /><p>{t("安装版本与界面版本不一致：界面为")} {APP_INFO.version}{t("。请关闭后重新打开 App，并核对安装包版本。")}</p></div>}

      <section className="oo-about-card" aria-label={t("应用更新")}><div className="oo-about-card-heading"><span><PackageCheck size={21} /><h2>{t("应用更新")}</h2></span><button type="button" className="oo-about-inline" disabled={checking} onClick={() => void checkVersion()}>{checking ? <LoaderCircle className="oo-spin" size={17} /> : <RefreshCw size={17} />}{checking ? t('检查中') : t('检查更新')}</button></div>
        {automatic?.supported && <button type="button" className="oo-about-auto" role="switch" aria-checked={automatic.enabled} onClick={automatic.toggle}>
          <span>{t('自动检查更新')}<small>{t('启动或返回前台时检查 GitHub，成功后 12 小时内不再自动检查。下载与安装需确认。')}</small></span>
          <i aria-hidden="true" />
        </button>}
        {!(automatic?.supported && automatic.enabled) && !check && <p className="oo-about-description">{t("手动从 GitHub Releases 检查新版本。下载与安装都需要你确认。")}</p>}
        {check?.status === 'no_release' && <div className="oo-about-check-result"><Info size={20} /><div><strong>{t("暂无已发布版本")}</strong><p>{t("仓库目前没有可用的正式 Release，请稍后再检查。")}</p></div></div>}
        {check?.status === 'current' && <div className="oo-about-check-result"><Check size={20} /><div><strong>{t("当前已是最新版本")}</strong><p>{release ? `GitHub 最新正式版本：${release.version}` : `当前版本：${currentVersion}`}</p></div></div>}
        {check?.status === 'update' && release && <div className="oo-about-check-result"><Download size={20} /><div><strong>{t("发现新版本")} {release.version}</strong><p>{date(release.publishedAt) ? `发布于 ${date(release.publishedAt)} · ` : ''}{release.asset.name} · {bytes(release.asset.size)}</p></div></div>}
        {checkedAt && <p className="oo-about-help">{t("上次检查：")}{checkedAt}</p>}
        {error && <div className="oo-about-error" role="alert"><CircleAlert size={17} /><p>{error}</p></div>}

        {nativeState.state !== 'idle' && <div className="oo-about-native-state" aria-label={t("更新操作状态")}>
          {downloading && <><strong>{t("正在下载更新")}</strong><progress aria-label={t("下载进度")} max={100} value={percent} /><p>{total ? `${bytes(loaded)} / ${bytes(total)}` : loaded ? `已下载 ${bytes(loaded)}` : '等待下载进度…'}{percent !== undefined ? ` · ${percent}%` : ''}</p><p className="oo-about-help">{t("可以离开此页，下载会继续。下载完成后需要手动安装。")}</p><button type="button" className="oo-about-secondary" disabled={Boolean(command) || !bridge?.cancelAppUpdate} onClick={() => nativeCommand('cancel')}><X size={17} />{t("取消下载")}</button></>}
          {nativeState.state === 'ready' && <><strong><FileCheck2 size={19} />{t("安装包已准备好")}</strong><p>{t("点击安装后，由安卓系统显示确认界面。")}</p></>}
          {nativeState.state === 'permission_required' && <><strong><ShieldCheck size={19} />{t("需要允许安装更新")}</strong><p>{t("安卓需要你允许此 App 安装应用。此权限只用于安装你手动下载的更新；设置完成返回后，再次点击安装。")}</p></>}
          {nativeState.state === 'installing' && <><strong>{t("正在处理安装请求")}</strong><p>{t("请按下方状态提示继续。安卓显示安装界面后，需要你确认安装。")}</p></>}
          {nativeState.state === 'cancelled' && <><strong>{t("下载已取消")}</strong><p>{t("可以重新检查版本，或再次手动下载。")}</p></>}
          {nativeState.state === 'error' && <><strong>{t("更新操作未完成")}</strong><p>{nativeState.message || '请重新读取状态，或检查网络后重试。'}</p></>}
          {nativeState.message && nativeState.state !== 'error' && <p className="oo-about-help">{nativeState.message}</p>}
          {prepared && <><button type="button" className="oo-about-primary" disabled={Boolean(command) || !bridge?.installAppUpdate} onClick={() => nativeCommand('install')}><PackageCheck size={18} />{nativeState.state === 'permission_required' ? '打开安装权限设置' : '安装更新'}</button>{!bridge?.installAppUpdate && <p className="oo-about-help">{t("安装更新需要在支持在线更新的安卓 App 中运行。")}</p>}</>}
          <button type="button" className="oo-about-inline oo-about-refresh-state" onClick={readNative}><RefreshCw size={15} />{t("重新读取状态")}</button>
        </div>}

        {check?.status === 'update' && release && !prepared && <><button type="button" className="oo-about-primary" disabled={!isAndroidUpdater || working} onClick={() => nativeCommand('download')}><Download size={18} />{nativeState.state === 'error' || nativeState.state === 'cancelled' ? t('重新下载更新') : t('下载更新')}</button>{!isAndroidUpdater && <p className="oo-about-help">{t("当前环境可检查版本；下载安装更新需在安卓 App 中运行。")}</p>}</>}
        {note && <p className="oo-about-help" role="status">{note}</p>}
        {release && <details className="oo-about-release"><summary>{t("版本更新记录")} <span>{release.tagName}</span></summary><pre>{release.notes.trim() || '该版本未填写更新说明。'}</pre></details>}
      </section>

      <section className="oo-about-card" aria-label={t("开源仓库")}><div className="oo-about-card-heading"><span><GitBranch size={21} /><h2>{t("开源仓库")}</h2></span></div><strong className="oo-about-repository">{APP_INFO.repository}</strong><p className="oo-about-repository-url">{APP_INFO.repositoryUrl}</p><div className="oo-about-repo-actions"><button type="button" className="oo-about-secondary" onClick={() => void copyText(APP_INFO.repositoryUrl)}><Copy size={17} />{t("复制地址")}</button><button type="button" className="oo-about-secondary" disabled={!canShare || sharing} onClick={() => void shareRepository()}><Share2 size={17} />{t("系统分享")}</button></div>{!canShare && <p className="oo-about-help">{t("当前环境不支持系统分享，可以复制仓库地址。")}</p>}</section>

      <section className="oo-about-card oo-about-licenses" aria-label={t("开源许可")}><div className="oo-about-card-heading"><span><ShieldCheck size={21} /><h2>{t("开源许可")}</h2></span></div><details><summary>{t("App · MIT 许可证")}</summary><pre>{appLicense}</pre></details><details><summary>{t("第三方开源许可")} <span>{thirdParty.length} {t("项")}</span></summary><p className="oo-about-help">{t("以下文本随 App 保存在本地。开发和构建工具不作为独立服务运行。")}</p>{thirdParty.map(item => <details className="oo-about-dependency" key={item.name}><summary>{item.name}<span>{item.license}</span></summary><pre>{item.text}</pre></details>)}</details><p className="oo-about-help">{t("应用图标由本项目绘制；论坛内容与账号权限由 openorigin 社区提供。")}</p></section>
    </main>
  </section>;
}
