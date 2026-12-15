export const FORUM_ORIGIN = 'https://openorigin.link';

declare global {
  interface Window {
    OpenOriginAndroid?: {
      openPage(url: string): void;
      share(title: string, url: string): void;
      setTheme(mode: string): void;
      beginGithub(authorizeUrl: string): void;
      download?(url: string, fileName: string): void;
      saveAccountCard?(uid: string, requestId: string): void;
      ready?(): void;
      setMediaSurface?(left: number, top: number, right: number, bottom: number): void;
      downloadAppUpdate?(url: string, sha256: string, size: number): void;
      cancelAppUpdate?(): void;
      installAppUpdate?(): void;
      getAppUpdateState?(): string;
      getUpdateAlerts?(): string;
      setUpdateAlerts?(enabled: boolean): void;
      openUpdateAlertSettings?(): void;
    };
  }
}

export function forumUrl(path: string): string {
  const url = new URL(path, FORUM_ORIGIN);
  if (url.origin !== FORUM_ORIGIN || url.username || url.password) {
    throw new Error('链接不属于 openorigin');
  }
  return url.href;
}

export function openForumPage(path: string): void {
  const url = forumUrl(path);
  const navigation = new CustomEvent('openorigin:navigate', { detail: { path: url }, cancelable: true });
  if (window.dispatchEvent(navigation)) notify('页面暂未就绪，请稍后重试。');
}

export function openAppPage(path: string): void {
  const url = forumUrl(path);
  const navigation = new CustomEvent('openorigin:navigate', { detail: { path: url, mode: 'page' }, cancelable: true });
  if (window.dispatchEvent(navigation)) notify('页面暂未就绪，请稍后重试。');
}

export function notify(message: string): void {
  window.dispatchEvent(new CustomEvent('openorigin:notification', { detail: { message } }));
}

export function showContentLink(path: string): void {
  try {
    const url = new URL(path, FORUM_ORIGIN);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) { notify('链接格式不受支持。'); return; }
    if (url.origin === FORUM_ORIGIN) openForumPage(url.href);
    else window.dispatchEvent(new CustomEvent('openorigin:content-link', { detail: { url: url.href } }));
  } catch { notify('链接格式不正确。'); }
}

export async function copyText(value: string, fallback: 'link' | 'text' = 'link'): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
    else {
      const input = document.createElement('textarea'); input.value = value; input.readOnly = true;
      input.style.position = 'fixed'; input.style.opacity = '0'; document.body.append(input);
      try { input.select(); if (!document.execCommand('copy')) throw new Error(); }
      finally { input.remove(); }
    }
    notify('已复制');
  } catch {
    if (fallback === 'text') { notify('未能复制，请长按文字手动复制。'); return; }
    window.dispatchEvent(new CustomEvent('openorigin:content-link', { detail: { url: value } }));
    notify('可长按链接选择并复制。');
  }
}

let savingCard = false;
const cardResult = {
  saved: '账号卡已保存',
  cancelled: '已取消保存账号卡',
  busy: '请先完成当前文件操作',
  failed: '账号卡保存失败，请重新选择保存位置。',
};

function nativeCard(uid: string, bridge: NonNullable<Window['OpenOriginAndroid']>): Promise<void> {
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  return new Promise<void>(resolve => {
    function finish(message?: string) {
      window.removeEventListener('openorigin:account-card', result);
      window.removeEventListener('pagehide', hide);
      window.clearTimeout(timeout);
      if (message) notify(message);
      resolve();
    }
    function hide() { finish(); }
    function result(event: Event) {
      const detail = (event as CustomEvent).detail;
      if (detail?.requestId !== requestId) return;
      const status = detail.status;
      finish(status === 'saved' || status === 'cancelled' || status === 'busy' ? cardResult[status as keyof typeof cardResult] : cardResult.failed);
    }
    const timeout = window.setTimeout(() => finish('账号卡保存结果未确认，请检查所选位置。'), 5 * 60_000);
    window.addEventListener('openorigin:account-card', result);
    window.addEventListener('pagehide', hide);
    try { bridge.saveAccountCard!(uid, requestId); }
    catch { finish(cardResult.failed); }
  });
}

export async function saveAccountCard(uid: string): Promise<void> {
  if (typeof uid !== 'string' || !/^[0-9]{6,10}$/.test(uid)) { notify('UID 格式不正确，无法保存账号卡。'); return; }
  if (savingCard) { notify(cardResult.busy); return; }
  savingCard = true;
  try {
    const bridge = window.OpenOriginAndroid;
    if (bridge) {
      if (!bridge.saveAccountCard) { notify('当前 App 不支持保存账号卡，请更新后重试。'); return; }
      await nativeCard(uid, bridge);
      return;
    }
    const content = `openorigin / O站\n登录网站：https://openorigin.link/login\n登录 UID：${uid}\n昵称不用于登录。\n此文件不包含密码，请独立妥善保管密码。\n`;
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    try {
      link.href = url;
      link.download = `openorigin-uid-${uid}.txt`;
      document.body.append(link);
      link.click();
      notify('已发起账号卡下载，请确认文件是否保存。');
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  } catch { notify(cardResult.failed); }
  finally { savingCard = false; }
}

export function downloadForumFile(path: string, fileName?: string): void {
  let url: URL;
  let decodedPath: string;
  try { url = new URL(path, FORUM_ORIGIN); decodedPath = decodeURIComponent(url.pathname); }
  catch { notify('下载链接格式不正确。'); return; }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !['openorigin.link', 'media.openorigin.link'].includes(url.hostname) || decodedPath.startsWith('/__openorigin_android__/')) {
    notify('下载链接不属于论坛附件服务。'); return;
  }
  if (window.OpenOriginAndroid?.download) { window.OpenOriginAndroid.download(url.href, fileName || ''); return; }
  notify('请在安卓 App 中保存附件。');
}

export function shareForumPage(title: string, path: string): void {
  const url = forumUrl(path);
  if (window.OpenOriginAndroid) window.OpenOriginAndroid.share(title, url);
  else if (navigator.share) void navigator.share({ title, url }).catch((error: unknown) => { if (!(error instanceof DOMException && error.name === 'AbortError')) void copyText(url); });
  else void copyText(url);
}

export function syncNativeTheme(mode: 'system' | 'light' | 'dark'): void {
  window.OpenOriginAndroid?.setTheme(mode);
}
